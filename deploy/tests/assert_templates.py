#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
assert_templates.py — CloudFormation 模板断言测试套件
用途：验证 deploy/cfn/*.yaml 模板是否符合设计规范（arch.md §5）
运行：uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py
"""

import sys
import os
import yaml

# ---------------------------------------------------------------------------
# CloudFormation SafeLoader — 识别短标签，转为 {"Fn::*": ...} 形式
# ---------------------------------------------------------------------------

class CfnLoader(yaml.SafeLoader):
    pass


def _make_tag_ctor(fn_key):
    def constructor(loader, node):
        if isinstance(node, yaml.ScalarNode):
            return {fn_key: loader.construct_scalar(node)}
        elif isinstance(node, yaml.SequenceNode):
            return {fn_key: loader.construct_sequence(node, deep=True)}
        else:
            return {fn_key: loader.construct_mapping(node, deep=True)}
    return constructor


_CFN_TAGS = [
    ('!Ref',         'Ref'),
    ('!Sub',         'Fn::Sub'),
    ('!GetAtt',      'Fn::GetAtt'),
    ('!ImportValue', 'Fn::ImportValue'),
    ('!Select',      'Fn::Select'),
    ('!Join',        'Fn::Join'),
    ('!If',          'Fn::If'),
    ('!Equals',      'Fn::Equals'),
    ('!FindInMap',   'Fn::FindInMap'),
    ('!Split',       'Fn::Split'),
    ('!Not',         'Fn::Not'),
    ('!And',         'Fn::And'),
    ('!Or',          'Fn::Or'),
    ('!Condition',   'Condition'),
    ('!GetAZs',      'Fn::GetAZs'),
    ('!Base64',      'Fn::Base64'),
]

for _tag, _fn in _CFN_TAGS:
    CfnLoader.add_constructor(_tag, _make_tag_ctor(_fn))


# ---------------------------------------------------------------------------
# Template loading helpers（Task 4+ 可追加更多测试，import 这些工具函数即可）
# ---------------------------------------------------------------------------

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CFN_DIR = os.path.join(REPO_ROOT, 'deploy', 'cfn')


def load_template(name):
    """按名字（不含 .yaml 后缀）从 deploy/cfn/ 加载模板。"""
    path = os.path.join(CFN_DIR, name + '.yaml')
    if not os.path.exists(path):
        raise FileNotFoundError('deploy/cfn/{}.yaml 不存在'.format(name))
    with open(path, 'r', encoding='utf-8') as fh:
        return yaml.load(fh, Loader=CfnLoader)


def resources_by_type(template, resource_type):
    """返回 {逻辑ID: 资源} 字典，只含指定类型的资源。"""
    return {
        lid: res
        for lid, res in template.get('Resources', {}).items()
        if res.get('Type') == resource_type
    }


# ---------------------------------------------------------------------------
# 测试注册表
# ---------------------------------------------------------------------------

_TESTS = []  # list of (name: str, fn: callable)


def register(name):
    """装饰器：把函数注册为一个命名测试。"""
    def decorator(fn):
        _TESTS.append((name, fn))
        return fn
    return decorator


# ---------------------------------------------------------------------------
# base.yaml 测试
# ---------------------------------------------------------------------------

def _load_base():
    return load_template('base')


@register('接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变')
def test_no_lb_no_listener_one_rule_one_cert():
    t = _load_base()

    # 模板里没有 LoadBalancer 与 Listener
    lb = resources_by_type(t, 'AWS::ElasticLoadBalancingV2::LoadBalancer')
    assert not lb, '模板包含 LoadBalancer 资源：{}'.format(list(lb.keys()))

    listeners = resources_by_type(t, 'AWS::ElasticLoadBalancingV2::Listener')
    assert not listeners, '模板包含 Listener 资源：{}'.format(list(listeners.keys()))

    # 恰好一条 ListenerRule
    rules = resources_by_type(t, 'AWS::ElasticLoadBalancingV2::ListenerRule')
    assert len(rules) == 1, '期望 1 条 ListenerRule，实际 {} 条'.format(len(rules))

    rule_props = list(rules.values())[0].get('Properties', {})

    # ListenerArn 来自参数 AlbListenerArn
    assert rule_props.get('ListenerArn') == {'Ref': 'AlbListenerArn'}, \
        'ListenerRule.ListenerArn 应为 Ref AlbListenerArn，实际：{}'.format(
            rule_props.get('ListenerArn'))

    # Priority 来自参数 ListenerRulePriority
    assert rule_props.get('Priority') == {'Ref': 'ListenerRulePriority'}, \
        'ListenerRule.Priority 应为 Ref ListenerRulePriority，实际：{}'.format(
            rule_props.get('Priority'))

    # 条件只有一项，且是 host-header，值包含 Ref DomainName
    conds = rule_props.get('Conditions', [])
    assert len(conds) == 1, '期望 1 个条件，实际 {} 个'.format(len(conds))
    cond = conds[0]
    assert cond.get('Field') == 'host-header', \
        '条件 Field 应为 host-header，实际：{}'.format(cond.get('Field'))
    # Values 可在顶层或在 HostHeaderConfig 内
    vals = cond.get('Values') or (cond.get('HostHeaderConfig') or {}).get('Values', [])
    assert {'Ref': 'DomainName'} in vals, \
        'host-header 条件应包含 Ref DomainName，实际：{}'.format(vals)

    # 动作只有一个 forward 到 WebTargetGroup
    actions = rule_props.get('Actions', [])
    assert len(actions) == 1, '期望 1 个动作，实际 {} 个'.format(len(actions))
    action = actions[0]
    assert action.get('Type') == 'forward', \
        '动作类型应为 forward，实际：{}'.format(action.get('Type'))
    tg_arn = action.get('TargetGroupArn')
    assert tg_arn == {'Ref': 'WebTargetGroup'}, \
        'forward 目标应为 Ref WebTargetGroup，实际：{}'.format(tg_arn)

    # 恰好一个 ListenerCertificate，ListenerArn 来自 AlbListenerArn
    lc = resources_by_type(t, 'AWS::ElasticLoadBalancingV2::ListenerCertificate')
    assert len(lc) == 1, '期望 1 个 ListenerCertificate，实际 {} 个'.format(len(lc))
    lc_props = list(lc.values())[0].get('Properties', {})
    assert lc_props.get('ListenerArn') == {'Ref': 'AlbListenerArn'}, \
        'ListenerCertificate.ListenerArn 应为 Ref AlbListenerArn，实际：{}'.format(
            lc_props.get('ListenerArn'))


@register('接入共用负载均衡不影响「我的秘书」/ 移除博客后「我的秘书」不受影响')
def test_no_deletion_policy_retain():
    t = _load_base()
    for lid, res in t.get('Resources', {}).items():
        policy = res.get('DeletionPolicy')
        assert policy != 'Retain', \
            '资源 {} 有 DeletionPolicy: Retain，删栈时不会删除'.format(lid)


@register('站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败')
def test_task_sg_ingress_only_from_alb():
    t = _load_base()
    sgs = resources_by_type(t, 'AWS::EC2::SecurityGroup')
    # 找任务安全组（逻辑 ID 含 Task 的 SecurityGroup）
    task_sgs = {lid: r for lid, r in sgs.items() if 'Task' in lid}
    assert task_sgs, '未找到逻辑 ID 含 Task 的 EC2::SecurityGroup'

    for lid, sg in task_sgs.items():
        props = sg.get('Properties', {})
        ingress = props.get('SecurityGroupIngress', [])
        assert len(ingress) == 1, \
            '{} 的入站规则数应为 1，实际 {}'.format(lid, len(ingress))
        rule = ingress[0]
        assert rule.get('IpProtocol') == 'tcp', \
            '{} 入站协议应为 tcp，实际：{}'.format(lid, rule.get('IpProtocol'))
        assert rule.get('FromPort') == 3000, \
            '{} FromPort 应为 3000，实际：{}'.format(lid, rule.get('FromPort'))
        assert rule.get('ToPort') == 3000, \
            '{} ToPort 应为 3000，实际：{}'.format(lid, rule.get('ToPort'))
        assert rule.get('SourceSecurityGroupId') == {'Ref': 'AlbSecurityGroupId'}, \
            '{} SourceSecurityGroupId 应为 Ref AlbSecurityGroupId，实际：{}'.format(
                lid, rule.get('SourceSecurityGroupId'))
        assert 'CidrIp' not in rule, '{} 入站规则不应有 CidrIp'.format(lid)
        assert 'CidrIpv6' not in rule, '{} 入站规则不应有 CidrIpv6'.format(lid)


@register('站点经 HTTPS 在公开域名提供服务 / 访客用 HTTPS 打开首页')
def test_https_cert_and_dns_alias():
    t = _load_base()
    params = t.get('Parameters', {})

    # DomainName 参数默认值为 blog.curryxu.com
    assert 'DomainName' in params, '参数 DomainName 不存在'
    assert params['DomainName'].get('Default') == 'blog.curryxu.com', \
        'DomainName 默认值应为 blog.curryxu.com，实际：{}'.format(
            params['DomainName'].get('Default'))

    # ACM 证书：DomainName = Ref DomainName，ValidationMethod = DNS
    certs = resources_by_type(t, 'AWS::CertificateManager::Certificate')
    assert certs, '未找到 ACM 证书资源'
    cert_props = list(certs.values())[0].get('Properties', {})
    assert cert_props.get('DomainName') == {'Ref': 'DomainName'}, \
        '证书 DomainName 应为 Ref DomainName，实际：{}'.format(cert_props.get('DomainName'))
    assert cert_props.get('ValidationMethod') == 'DNS', \
        '证书 ValidationMethod 应为 DNS，实际：{}'.format(cert_props.get('ValidationMethod'))

    # DNS A 别名记录：Name = Ref DomainName，指向 AlbDnsName / AlbCanonicalHostedZoneId
    records = resources_by_type(t, 'AWS::Route53::RecordSet')
    assert records, '未找到 Route53 记录'
    rec_props = list(records.values())[0].get('Properties', {})
    assert rec_props.get('Type') == 'A', \
        'DNS 记录类型应为 A，实际：{}'.format(rec_props.get('Type'))
    assert rec_props.get('Name') == {'Ref': 'DomainName'}, \
        'DNS 记录名称应为 Ref DomainName，实际：{}'.format(rec_props.get('Name'))
    alias = rec_props.get('AliasTarget', {})
    assert alias.get('DNSName') == {'Ref': 'AlbDnsName'}, \
        'AliasTarget.DNSName 应为 Ref AlbDnsName，实际：{}'.format(alias.get('DNSName'))
    assert alias.get('HostedZoneId') == {'Ref': 'AlbCanonicalHostedZoneId'}, \
        'AliasTarget.HostedZoneId 应为 Ref AlbCanonicalHostedZoneId，实际：{}'.format(
            alias.get('HostedZoneId'))


@register('（支撑）站点目标组')
def test_web_target_group():
    t = _load_base()
    tgs = resources_by_type(t, 'AWS::ElasticLoadBalancingV2::TargetGroup')
    assert tgs, '未找到 TargetGroup 资源'
    tg_props = list(tgs.values())[0].get('Properties', {})

    assert tg_props.get('Protocol') == 'HTTP', \
        'TargetGroup 协议应为 HTTP，实际：{}'.format(tg_props.get('Protocol'))
    assert tg_props.get('Port') == 3000, \
        'TargetGroup 端口应为 3000，实际：{}'.format(tg_props.get('Port'))
    assert tg_props.get('TargetType') == 'ip', \
        'TargetType 应为 ip，实际：{}'.format(tg_props.get('TargetType'))
    assert tg_props.get('HealthCheckPath') == '/healthz', \
        'HealthCheckPath 应为 /healthz，实际：{}'.format(tg_props.get('HealthCheckPath'))
    matcher = tg_props.get('Matcher', {})
    assert matcher.get('HttpCode') == '200', \
        'Matcher.HttpCode 应为 "200"，实际：{}'.format(matcher.get('HttpCode'))
    assert tg_props.get('VpcId') == {'Ref': 'VpcId'}, \
        'VpcId 应为 Ref VpcId，实际：{}'.format(tg_props.get('VpcId'))


@register('（支撑）仓库标签不可变且只保留 10 个镜像')
def test_ecr_repo_immutable_lifecycle():
    t = _load_base()
    repos = resources_by_type(t, 'AWS::ECR::Repository')
    assert repos, '未找到 ECR 仓库资源'
    repo_props = list(repos.values())[0].get('Properties', {})

    assert repo_props.get('ImageTagMutability') == 'IMMUTABLE', \
        'ImageTagMutability 应为 IMMUTABLE，实际：{}'.format(
            repo_props.get('ImageTagMutability'))

    lifecycle = repo_props.get('LifecyclePolicy', {})
    policy_text = lifecycle.get('LifecyclePolicyText', '')
    assert '10' in str(policy_text), \
        '生命周期策略应包含保留数量 10，实际：{}'.format(policy_text)


# ---------------------------------------------------------------------------
# Task 4 追加：执行角色、日志、告警与预算断言
# ---------------------------------------------------------------------------

@register('密钥只存在于密钥服务与运行时 / 执行角色只能读 curryxu-blog 前缀的密钥')
def test_execution_role_secrets_access():
    t = _load_base()
    # 模板里只能有一个 IAM Role（执行角色），没有任务角色（D10）
    roles = resources_by_type(t, 'AWS::IAM::Role')
    assert len(roles) == 1, \
        '模板里应只有一个 AWS::IAM::Role（执行角色），实际 {} 个：{}'.format(
            len(roles), list(roles.keys()))

    role_props = list(roles.values())[0].get('Properties', {})
    policies = role_props.get('Policies', [])

    # 在内联策略里找到 secretsmanager:GetSecretValue 并检查资源
    found = False
    for policy in policies:
        doc = policy.get('PolicyDocument', {})
        for stmt in doc.get('Statement', []):
            actions = stmt.get('Action', [])
            if isinstance(actions, str):
                actions = [actions]
            if 'secretsmanager:GetSecretValue' in actions:
                found = True
                resources = stmt.get('Resource', [])
                if isinstance(resources, str):
                    resources = [resources]
                # 不能有 *
                assert '*' not in resources, \
                    'secretsmanager:GetSecretValue 资源不能包含 *'
                # 至少一个资源包含 curryxu-blog/*
                has_prefix = any('curryxu-blog/*' in str(r) for r in resources)
                assert has_prefix, \
                    'secretsmanager:GetSecretValue 资源应包含 curryxu-blog/*，实际：{}'.format(resources)
    assert found, '执行角色内联策略里未找到 secretsmanager:GetSecretValue'


@register('（支撑）日志组保留 14 天')
def test_log_group_14_day_retention():
    t = _load_base()
    lgs = resources_by_type(t, 'AWS::Logs::LogGroup')
    assert lgs, '未找到 AWS::Logs::LogGroup 资源'
    lg_props = list(lgs.values())[0].get('Properties', {})
    assert lg_props.get('RetentionInDays') == 14, \
        '日志组保留天数应为 14，实际：{}'.format(lg_props.get('RetentionInDays'))
    assert lg_props.get('LogGroupName') == '/ecs/curryxu-blog/web', \
        '日志组名称应为 /ecs/curryxu-blog/web，实际：{}'.format(lg_props.get('LogGroupName'))


@register('发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 告警')
def test_cloudwatch_alarms():
    t = _load_base()
    alarms = resources_by_type(t, 'AWS::CloudWatch::Alarm')
    assert len(alarms) == 4, '期望 4 条 CloudWatch 告警，实际 {} 条'.format(len(alarms))

    alert_ref = {'Ref': 'AlertTopicArn'}
    for lid, alarm in alarms.items():
        props = alarm.get('Properties', {})
        assert alert_ref in props.get('AlarmActions', []), \
            '告警 {} AlarmActions 应含 Ref AlertTopicArn'.format(lid)
        assert alert_ref in props.get('OKActions', []), \
            '告警 {} OKActions 应含 Ref AlertTopicArn'.format(lid)
        assert props.get('TreatMissingData') == 'notBreaching', \
            '告警 {} TreatMissingData 应为 notBreaching'.format(lid)

    metrics = {a['Properties']['MetricName']: a['Properties'] for a in alarms.values()}

    # UnHealthyHostCount ≥ 1
    assert 'UnHealthyHostCount' in metrics, '未找到 UnHealthyHostCount 告警'
    u = metrics['UnHealthyHostCount']
    assert u.get('Threshold') == 1, \
        'UnHealthyHostCount 阈值应为 1，实际：{}'.format(u.get('Threshold'))
    u_dims = {d['Name']: d['Value'] for d in u.get('Dimensions', [])}
    assert u_dims.get('TargetGroup') == {'Fn::GetAtt': 'WebTargetGroup.TargetGroupFullName'}, \
        'UnHealthyHostCount TargetGroup 应为 GetAtt WebTargetGroup.TargetGroupFullName，实际：{}'.format(
            u_dims.get('TargetGroup'))
    assert u_dims.get('LoadBalancer') == {'Ref': 'AlbFullName'}, \
        'UnHealthyHostCount LoadBalancer 应为 Ref AlbFullName，实际：{}'.format(
            u_dims.get('LoadBalancer'))

    # HTTPCode_Target_5XX_Count ≥ 10，5 分钟 Sum
    assert 'HTTPCode_Target_5XX_Count' in metrics, '未找到 HTTPCode_Target_5XX_Count 告警'
    h = metrics['HTTPCode_Target_5XX_Count']
    assert h.get('Threshold') == 10, \
        'HTTPCode_Target_5XX_Count 阈值应为 10，实际：{}'.format(h.get('Threshold'))
    assert h.get('Statistic') == 'Sum', \
        'HTTPCode_Target_5XX_Count 统计应为 Sum，实际：{}'.format(h.get('Statistic'))
    h_dims = {d['Name']: d['Value'] for d in h.get('Dimensions', [])}
    assert h_dims.get('TargetGroup') == {'Fn::GetAtt': 'WebTargetGroup.TargetGroupFullName'}, \
        'HTTPCode_Target_5XX_Count TargetGroup 应为 GetAtt WebTargetGroup.TargetGroupFullName，实际：{}'.format(
            h_dims.get('TargetGroup'))
    assert h_dims.get('LoadBalancer') == {'Ref': 'AlbFullName'}, \
        'HTTPCode_Target_5XX_Count LoadBalancer 应为 Ref AlbFullName，实际：{}'.format(
            h_dims.get('LoadBalancer'))

    # MemoryUtilization > 80，连续 3 个 5 分钟周期
    assert 'MemoryUtilization' in metrics, '未找到 MemoryUtilization 告警'
    mem = metrics['MemoryUtilization']
    assert mem.get('Namespace') == 'AWS/ECS', \
        'MemoryUtilization Namespace 应为 AWS/ECS，实际：{}'.format(mem.get('Namespace'))
    assert mem.get('Threshold') == 80, \
        'MemoryUtilization 阈值应为 80，实际：{}'.format(mem.get('Threshold'))
    assert mem.get('EvaluationPeriods') == 3, \
        'MemoryUtilization EvaluationPeriods 应为 3，实际：{}'.format(mem.get('EvaluationPeriods'))
    mem_dims = {d['Name']: d['Value'] for d in mem.get('Dimensions', [])}
    assert mem_dims.get('ClusterName') == {'Ref': 'ClusterName'}, \
        'MemoryUtilization ClusterName 维度应为 Ref ClusterName，实际：{}'.format(
            mem_dims.get('ClusterName'))
    assert mem_dims.get('ServiceName') == 'curryxu-blog-web', \
        'MemoryUtilization ServiceName 维度应为 curryxu-blog-web，实际：{}'.format(
            mem_dims.get('ServiceName'))

    # CpuUtilization > 70，连续 3 个 5 分钟周期
    assert 'CpuUtilization' in metrics, '未找到 CpuUtilization 告警'
    cpu = metrics['CpuUtilization']
    assert cpu.get('Namespace') == 'AWS/ECS', \
        'CpuUtilization Namespace 应为 AWS/ECS，实际：{}'.format(cpu.get('Namespace'))
    assert cpu.get('Threshold') == 70, \
        'CpuUtilization 阈值应为 70，实际：{}'.format(cpu.get('Threshold'))
    assert cpu.get('EvaluationPeriods') == 3, \
        'CpuUtilization EvaluationPeriods 应为 3，实际：{}'.format(cpu.get('EvaluationPeriods'))
    cpu_dims = {d['Name']: d['Value'] for d in cpu.get('Dimensions', [])}
    assert cpu_dims.get('ClusterName') == {'Ref': 'ClusterName'}, \
        'CpuUtilization ClusterName 维度应为 Ref ClusterName，实际：{}'.format(
            cpu_dims.get('ClusterName'))
    assert cpu_dims.get('ServiceName') == 'curryxu-blog-web', \
        'CpuUtilization ServiceName 维度应为 curryxu-blog-web，实际：{}'.format(
            cpu_dims.get('ServiceName'))


@register('（支撑）预算只统计博客')
def test_budget_blog_only():
    t = _load_base()
    budgets = resources_by_type(t, 'AWS::Budgets::Budget')
    assert budgets, '未找到 AWS::Budgets::Budget 资源'
    assert len(budgets) == 1, '期望 1 个预算，实际 {} 个'.format(len(budgets))

    lid, budget = list(budgets.items())[0]
    # 资源带条件 BudgetEnabled（CreateBudget 为 true 时才创建）
    assert budget.get('Condition') == 'BudgetEnabled', \
        '预算资源应有条件 BudgetEnabled，实际：{}'.format(budget.get('Condition'))
    # 条件定义在模板里
    conds = t.get('Conditions', {})
    assert 'BudgetEnabled' in conds, '模板未定义条件 BudgetEnabled'

    props = budget.get('Properties', {})
    b = props.get('Budget', {})

    # 名称
    assert b.get('BudgetName') == 'curryxu-blog-monthly', \
        '预算名称应为 curryxu-blog-monthly，实际：{}'.format(b.get('BudgetName'))

    # 上限来自参数 BudgetLimitUsd（默认 20）
    amount = b.get('BudgetLimit', {}).get('Amount')
    assert amount in ({'Ref': 'BudgetLimitUsd'}, {'Fn::Sub': '${BudgetLimitUsd}'}), \
        '预算 Amount 应来自参数 BudgetLimitUsd，实际：{}'.format(amount)

    # CostFilters 恰为 user:Project$curryxu-blog
    cf = b.get('CostFilters', {})
    tag_vals = cf.get('TagKeyValue', [])
    assert 'user:Project$curryxu-blog' in tag_vals, \
        'CostFilters.TagKeyValue 应包含 user:Project$curryxu-blog，实际：{}'.format(tag_vals)

    # 两条通知：ACTUAL 超 80%，FORECASTED 超 100%
    notifs = props.get('NotificationsWithSubscribers', [])
    assert len(notifs) == 2, '期望 2 条通知，实际 {} 条'.format(len(notifs))
    types_thresholds = {
        (n['Notification']['NotificationType'], n['Notification']['Threshold'])
        for n in notifs
    }
    assert ('ACTUAL', 80) in types_thresholds, \
        '未找到 ACTUAL 超 80% 的通知，实际：{}'.format(types_thresholds)
    assert ('FORECASTED', 100) in types_thresholds, \
        '未找到 FORECASTED 超 100% 的通知，实际：{}'.format(types_thresholds)


@register('（支撑）标签')
def test_no_hardcoded_wrong_project_tag():
    t = _load_base()
    for lid, res in t.get('Resources', {}).items():
        tags = res.get('Properties', {}).get('Tags', [])
        for tag in tags:
            key = tag.get('Key')
            val = tag.get('Value')
            # 若资源逐项写死了 Project 标签，值只能是 curryxu-blog（栈标签由 cfn_deploy 统一传入）
            if key == 'Project' and isinstance(val, str):
                assert val == 'curryxu-blog', \
                    '资源 {} 写死了 Project 标签值 {}（应由栈标签统一传入）'.format(lid, val)


# ---------------------------------------------------------------------------
# 运行器
# ---------------------------------------------------------------------------

def run_all():
    failures = 0
    for name, fn in _TESTS:
        try:
            fn()
            print('通过 {}'.format(name))
        except (AssertionError, FileNotFoundError, Exception) as exc:
            print('失败 {}：{}'.format(name, exc))
            failures += 1
    return failures


if __name__ == '__main__':
    sys.exit(1 if run_all() else 0)
