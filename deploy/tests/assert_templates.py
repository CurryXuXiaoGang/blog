#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
assert_templates.py — CloudFormation 模板断言测试套件
用途：验证 deploy/cfn/*.yaml 模板是否符合设计规范（arch.md §5）
运行：uv run --with pyyaml==6.0.5 python deploy/tests/assert_templates.py
"""

import sys
import os
import glob
import json
import re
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
        # 只有图片桶可以且必须保留（删基础设施时不删图片）
        if lid == 'MediaBucket':
            continue
        for key in ('DeletionPolicy', 'UpdateReplacePolicy'):
            assert res.get(key) != 'Retain', \
                '资源 {} 有 {}: Retain，删栈时不会删除'.format(lid, key)
    bucket = t.get('Resources', {}).get('MediaBucket', {})
    assert bucket.get('DeletionPolicy') == 'Retain', '图片桶 DeletionPolicy 应为 Retain'
    assert bucket.get('UpdateReplacePolicy') == 'Retain', '图片桶 UpdateReplacePolicy 应为 Retain'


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


@register('站点经 HTTPS 提供服务 / 访客用 HTTPS 打开首页')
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
    # DomainValidationOptions：HostedZoneId 来自参数 HostedZoneId
    dvo = cert_props.get('DomainValidationOptions', [])
    assert dvo, '证书缺少 DomainValidationOptions'
    dvo_hosted_zone_ids = [o.get('HostedZoneId') for o in dvo]
    assert {'Ref': 'HostedZoneId'} in dvo_hosted_zone_ids, \
        'DomainValidationOptions 应含 HostedZoneId: Ref HostedZoneId，实际：{}'.format(dvo)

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
    policy_json = json.loads(str(policy_text))
    count_number = policy_json['rules'][0]['selection']['countNumber']
    assert count_number == 10, \
        '生命周期策略 countNumber 应为 10，实际：{}'.format(count_number)


# ---------------------------------------------------------------------------
# Task 4 追加：执行角色、日志、告警与预算断言
# ---------------------------------------------------------------------------

_DB_REQ = '后端只经校验证书的加密连接访问线上数据库'
_AUTHOR_REQ = '作者配置缺失时一律拒绝'
_AUTHOR_PARAMETER_ARN = ('arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}'
                         ':parameter/curryxu-blog/author-account-id')


@register(_AUTHOR_REQ + ' / base 栈只在参数存在时输出它的 ARN')
def test_base_author_parameter_output():
    t = _load_base()
    param = dict(t.get('Parameters', {}).get('AuthorParameterExists', {}))
    param.pop('Description', None)
    assert param == {'Type': 'String', 'Default': 'false', 'AllowedValues': ['true', 'false']}, \
        '参数 AuthorParameterExists 不符：{}'.format(param)
    condition = t.get('Conditions', {}).get('HasAuthorParameter')
    assert condition == {'Fn::Equals': [{'Ref': 'AuthorParameterExists'}, 'true']}, \
        '条件 HasAuthorParameter 不符：{}'.format(condition)
    output = t.get('Outputs', {}).get('AuthorParameterArn')
    assert output == {'Condition': 'HasAuthorParameter',
                      'Value': {'Fn::Sub': _AUTHOR_PARAMETER_ARN}}, \
        '输出 AuthorParameterArn 应带条件且不导出，实际：{}'.format(output)


@register(_DB_REQ + ' / 执行角色只能读博客数据库这一个密钥')
def test_execution_role_reads_only_blog_db_secret():
    t = _load_base()
    # 模板里只有执行角色与任务角色两个 IAM Role
    roles = resources_by_type(t, 'AWS::IAM::Role')
    assert sorted(roles) == ['ExecutionRole', 'TaskRole'], \
        '模板里应只有 ExecutionRole 与 TaskRole 两个 AWS::IAM::Role，实际：{}'.format(list(roles.keys()))
    assert not resources_by_type(t, 'AWS::IAM::Policy'), '不应另外挂 AWS::IAM::Policy'

    props = roles['ExecutionRole']['Properties']
    assert props.get('ManagedPolicyArns') == [
        {'Fn::Sub': 'arn:${AWS::Partition}:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy'}
    ], '托管策略应只有 ECS 任务执行策略，实际：{}'.format(props.get('ManagedPolicyArns'))
    assert props.get('Policies') == [{
        'PolicyName': 'read-blog-db-secret',
        'PolicyDocument': {'Version': '2012-10-17', 'Statement': [{
            'Effect': 'Allow',
            'Action': 'secretsmanager:GetSecretValue',
            'Resource': {'Ref': 'BlogDbSecretArn'},
        }]},
    }, {'Fn::If': ['HasAuthorParameter', {
        'PolicyName': 'read-author-parameter',
        'PolicyDocument': {'Version': '2012-10-17', 'Statement': [{
            'Effect': 'Allow',
            'Action': 'ssm:GetParameters',
            'Resource': {'Fn::Sub': _AUTHOR_PARAMETER_ARN},
        }]},
    }, {'Ref': 'AWS::NoValue'}]}], '内联策略应只有数据库密钥与（有参数时）作者账号参数，实际：{}'.format(
        props.get('Policies'))


@register(_DB_REQ + ' / 数据库安全组只向博客任务放行 5432')
def test_db_ingress_from_web_task():
    t = _load_base()
    params = t.get('Parameters', {})
    assert params.get('DbSecurityGroupId', {}).get('Type') == 'AWS::EC2::SecurityGroup::Id', \
        '参数 DbSecurityGroupId 类型应为 AWS::EC2::SecurityGroup::Id'
    rules = resources_by_type(t, 'AWS::EC2::SecurityGroupIngress')
    assert len(rules) == 1, '期望 1 个 SecurityGroupIngress，实际 {} 个'.format(len(rules))
    props = dict(list(rules.values())[0]['Properties'])
    props.pop('Description', None)
    assert props == {
        'GroupId': {'Ref': 'DbSecurityGroupId'},
        'IpProtocol': 'tcp',
        'FromPort': 5432,
        'ToPort': 5432,
        'SourceSecurityGroupId': {'Ref': 'WebTaskSecurityGroup'},
    }, '数据库入站规则不符：{}'.format(props)


@register(_DB_REQ + ' / 任务安全组描述不变（改了会替换安全组）')
def test_task_sg_description_unchanged():
    t = _load_base()
    desc = t['Resources']['WebTaskSecurityGroup']['Properties']['GroupDescription']
    assert desc == 'Blog web tasks - port 3000 from the shared ALB only', \
        'GroupDescription 被改了：{}'.format(desc)


@register(_DB_REQ + ' / 后端镜像仓库不可变且只保留 10 个镜像')
def test_api_repository():
    t = _load_base()
    repos = {r['Properties'].get('RepositoryName'): r['Properties']
             for r in resources_by_type(t, 'AWS::ECR::Repository').values()}
    assert 'curryxu-blog-api' in repos, '缺仓库 curryxu-blog-api，实际：{}'.format(list(repos))
    props = repos['curryxu-blog-api']
    assert props.get('ImageTagMutability') == 'IMMUTABLE', 'ImageTagMutability 应为 IMMUTABLE'
    rule = json.loads(props['LifecyclePolicy']['LifecyclePolicyText'])['rules'][0]
    assert rule['selection']['countNumber'] == 10 and rule['action']['type'] == 'expire', \
        '生命周期应只保留 10 个镜像，实际：{}'.format(rule)


@register(_DB_REQ + ' / 后端日志组保留 14 天')
def test_api_log_group():
    t = _load_base()
    groups = {r['Properties'].get('LogGroupName'): r['Properties']
              for r in resources_by_type(t, 'AWS::Logs::LogGroup').values()}
    assert '/ecs/curryxu-blog/api' in groups, '缺日志组 /ecs/curryxu-blog/api'
    assert groups['/ecs/curryxu-blog/api'].get('RetentionInDays') == 14, '应保留 14 天'


@register(_DB_REQ + ' / base 栈输出后端所需的四个值且不导出')
def test_api_outputs_not_exported():
    t = _load_base()
    params = t.get('Parameters', {})
    for name in ('DbEndpoint', 'BlogDbSecretArn'):
        assert params.get(name, {}).get('Type') == 'String', '参数 {} 应为 String'.format(name)
    outputs = t.get('Outputs', {})
    expected = {
        'ApiRepositoryUri': {'Fn::GetAtt': 'ApiRepository.RepositoryUri'},
        'ApiLogGroupName': {'Ref': 'ApiLogGroup'},
        'DbHost': {'Ref': 'DbEndpoint'},
        'DbSecretArn': {'Ref': 'BlogDbSecretArn'},
    }
    for name, value in expected.items():
        assert name in outputs, '缺输出 {}'.format(name)
        assert outputs[name].get('Value') == value, \
            '输出 {} 应为 {}，实际：{}'.format(name, value, outputs[name].get('Value'))
        assert 'Export' not in outputs[name], '输出 {} 不应 Export'.format(name)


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
    # 待审核提醒单独核对（见文末）；按名称取出它之后，其余必须恰为原来 4 条
    reminders = [lid for lid, a in alarms.items()
                 if a['Properties'].get('AlarmName') == _REMIND_ALARM_NAME]
    assert len(reminders) == 1, '提醒告警应恰有一条，实际：{}'.format(reminders)
    del alarms[reminders[0]]
    names = sorted(a['Properties'].get('AlarmName', '') for a in alarms.values())
    assert names == ['curryxu-blog-5xx-count', 'curryxu-blog-cpu-high',
                     'curryxu-blog-memory-high', 'curryxu-blog-unhealthy-hosts'], \
        '其余告警应恰为原来 4 条，实际：{}'.format(names)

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

    # AWS/ECS 的指标名大小写敏感，拼错的告警永远收不到数据（TreatMissingData=notBreaching 下永远是 OK）。
    # 允许集合取自 AWS 文档「Amazon ECS CloudWatch metrics」。
    aws_ecs_metrics = {'CPUUtilization', 'MemoryUtilization', 'EBSFilesystemUtilization'}
    for lid, alarm in alarms.items():
        props = alarm.get('Properties', {})
        if props.get('Namespace') == 'AWS/ECS':
            assert props.get('MetricName') in aws_ecs_metrics, \
                '告警 {} 的 AWS/ECS 指标名 {} 不在 AWS 文档的指标里（大小写敏感）：{}'.format(
                    lid, props.get('MetricName'), sorted(aws_ecs_metrics))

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

    # 所有 4 条告警都应有 Period == 300
    for lid, alarm in alarms.items():
        props = alarm.get('Properties', {})
        assert props.get('Period') == 300, \
            '告警 {} Period 应为 300，实际：{}'.format(lid, props.get('Period'))

    # UnHealthyHostCount：断言 Statistic
    u = metrics['UnHealthyHostCount']
    assert u.get('Statistic') == 'Average', \
        'UnHealthyHostCount Statistic 应为 Average，实际：{}'.format(u.get('Statistic'))

    # MemoryUtilization > 80，连续 3 个 5 分钟周期
    assert 'MemoryUtilization' in metrics, '未找到 MemoryUtilization 告警'
    mem = metrics['MemoryUtilization']
    assert mem.get('Namespace') == 'AWS/ECS', \
        'MemoryUtilization Namespace 应为 AWS/ECS，实际：{}'.format(mem.get('Namespace'))
    assert mem.get('Threshold') == 80, \
        'MemoryUtilization 阈值应为 80，实际：{}'.format(mem.get('Threshold'))
    assert mem.get('EvaluationPeriods') == 3, \
        'MemoryUtilization EvaluationPeriods 应为 3，实际：{}'.format(mem.get('EvaluationPeriods'))
    assert mem.get('DatapointsToAlarm') == 3, \
        'MemoryUtilization DatapointsToAlarm 应为 3，实际：{}'.format(mem.get('DatapointsToAlarm'))
    mem_dims = {d['Name']: d['Value'] for d in mem.get('Dimensions', [])}
    assert mem_dims.get('ClusterName') == {'Ref': 'ClusterName'}, \
        'MemoryUtilization ClusterName 维度应为 Ref ClusterName，实际：{}'.format(
            mem_dims.get('ClusterName'))
    assert mem_dims.get('ServiceName') == 'curryxu-blog-web', \
        'MemoryUtilization ServiceName 维度应为 curryxu-blog-web，实际：{}'.format(
            mem_dims.get('ServiceName'))

    # CPUUtilization > 70，连续 3 个 5 分钟周期
    assert 'CPUUtilization' in metrics, '未找到 CPUUtilization 告警'
    cpu = metrics['CPUUtilization']
    assert cpu.get('Namespace') == 'AWS/ECS', \
        'CPUUtilization Namespace 应为 AWS/ECS，实际：{}'.format(cpu.get('Namespace'))
    assert cpu.get('Threshold') == 70, \
        'CPUUtilization 阈值应为 70，实际：{}'.format(cpu.get('Threshold'))
    assert cpu.get('EvaluationPeriods') == 3, \
        'CPUUtilization EvaluationPeriods 应为 3，实际：{}'.format(cpu.get('EvaluationPeriods'))
    assert cpu.get('DatapointsToAlarm') == 3, \
        'CPUUtilization DatapointsToAlarm 应为 3，实际：{}'.format(cpu.get('DatapointsToAlarm'))
    cpu_dims = {d['Name']: d['Value'] for d in cpu.get('Dimensions', [])}
    assert cpu_dims.get('ClusterName') == {'Ref': 'ClusterName'}, \
        'CPUUtilization ClusterName 维度应为 Ref ClusterName，实际：{}'.format(
            cpu_dims.get('ClusterName'))
    assert cpu_dims.get('ServiceName') == 'curryxu-blog-web', \
        'CPUUtilization ServiceName 维度应为 curryxu-blog-web，实际：{}'.format(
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

    # 两条通知：ACTUAL 超 80%，FORECASTED 超 100%，均为 PERCENTAGE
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
    for notif in notifs:
        tt = notif['Notification'].get('ThresholdType')
        assert tt == 'PERCENTAGE', \
            '通知 ThresholdType 应为 PERCENTAGE，实际：{}'.format(tt)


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


_MEDIA_REQ = '删除基础设施时保留图片'
_MEDIA_BUCKET_NAME = 'curryxu-blog-media-${AWS::AccountId}-${AWS::Region}'
_AGENT_REQ = '通道权限最多只能存草稿'


def _agent_uploader_statement(action, resource):
    return {'Fn::If': ['HasAgentUploader', {
        'Effect': 'Allow',
        'Principal': {'AWS': {'Fn::Sub':
                      'arn:${AWS::Partition}:iam::${AWS::AccountId}:user/${AgentUploaderUser}'}},
        'Action': action,
        'Resource': {'Fn::Sub': resource},
    }, {'Ref': 'AWS::NoValue'}]}


@register(_AGENT_REQ + ' / 未指定即关闭')
def test_agent_uploader_parameter_and_condition():
    t = _load_base()
    param = dict(t.get('Parameters', {}).get('AgentUploaderUser') or {})
    param.pop('Description', None)
    pattern = param.pop('AllowedPattern', None)
    assert param == {'Type': 'String', 'Default': ''}, 'AgentUploaderUser 参数不符：{}'.format(param)
    assert pattern, 'AgentUploaderUser 缺 AllowedPattern'
    for ok in ('', 'robot', 'a.b_c-d+e=f,g@h', 'u' * 64):
        assert re.fullmatch(pattern, ok), 'AllowedPattern 应接受 {!r}'.format(ok)
    for bad in ('path/robot', '*', 'ro?bot', 'a b', 'a:b', '${AWS::AccountId}', 'u' * 65):
        assert not re.fullmatch(pattern, bad), 'AllowedPattern 不应接受 {!r}'.format(bad)
    condition = t.get('Conditions', {}).get('HasAgentUploader')
    assert condition == {'Fn::Not': [{'Fn::Equals': [{'Ref': 'AgentUploaderUser'}, '']}]}, \
        'HasAgentUploader 应为 AgentUploaderUser 非空，实际：{}'.format(condition)


@register(_AGENT_REQ + ' / 指定了调用方')
def test_agent_uploader_has_no_other_grant():
    # 投递方的授权只能在桶策略里（内容由桶策略断言钉住），不能另挂身份策略
    t = _load_base()
    for kind in ('User', 'Group', 'Policy', 'ManagedPolicy', 'UserPolicy', 'GroupPolicy',
                 'RolePolicy', 'AccessKey'):
        found = list(resources_by_type(t, 'AWS::IAM::' + kind))
        assert not found, '不应有 AWS::IAM::{}：{}'.format(kind, found)


@register(_MEDIA_REQ + ' / 图片桶私有、加密、只走 TLS、保留')
def test_media_bucket_private_encrypted_retained():
    t = _load_base()
    buckets = resources_by_type(t, 'AWS::S3::Bucket')
    assert list(buckets) == ['MediaBucket'], '应只有一个桶 MediaBucket，实际：{}'.format(list(buckets))
    bucket = buckets['MediaBucket']
    assert bucket.get('DeletionPolicy') == 'Retain', 'DeletionPolicy 应为 Retain'
    assert bucket.get('UpdateReplacePolicy') == 'Retain', 'UpdateReplacePolicy 应为 Retain'
    assert 'Condition' not in bucket, '图片桶不应带条件'

    props = bucket['Properties']
    assert props == {
        'BucketName': {'Fn::Sub': _MEDIA_BUCKET_NAME},
        'PublicAccessBlockConfiguration': {
            'BlockPublicAcls': True, 'BlockPublicPolicy': True,
            'IgnorePublicAcls': True, 'RestrictPublicBuckets': True,
        },
        'BucketEncryption': {'ServerSideEncryptionConfiguration': [
            {'ServerSideEncryptionByDefault': {'SSEAlgorithm': 'AES256'}}]},
        'OwnershipControls': {'Rules': [{'ObjectOwnership': 'BucketOwnerEnforced'}]},
        'LifecycleConfiguration': {'Rules': [
            {'Id': 'expire-trash', 'Status': 'Enabled', 'Prefix': 'trash/', 'ExpirationInDays': 30},
            {'Id': 'expire-inbox', 'Status': 'Enabled', 'Prefix': 'inbox/', 'ExpirationInDays': 7},
            {'Id': 'expire-inbox-results', 'Status': 'Enabled', 'Prefix': 'inbox-results/',
             'ExpirationInDays': 7}]},
    }, '图片桶属性不符：{}'.format(props)

    policies = resources_by_type(t, 'AWS::S3::BucketPolicy')
    assert len(policies) == 1, '应恰有 1 个桶策略，实际 {} 个'.format(len(policies))
    policy = list(policies.values())[0]['Properties']
    assert policy.get('Bucket') == {'Ref': 'MediaBucket'}, '桶策略应挂在图片桶上'
    assert policy.get('PolicyDocument') == {'Version': '2012-10-17', 'Statement': [{
        'Effect': 'Deny',
        'Principal': '*',
        'Action': 's3:*',
        'Resource': [{'Fn::GetAtt': 'MediaBucket.Arn'}, {'Fn::Sub': '${MediaBucket.Arn}/*'}],
        'Condition': {'Bool': {'aws:SecureTransport': 'false'}},
    },
        _agent_uploader_statement('s3:PutObject', '${MediaBucket.Arn}/inbox/*'),
        _agent_uploader_statement('s3:GetObject', '${MediaBucket.Arn}/inbox-results/*'),
    ]}, '桶策略应只有拒绝非 TLS 与两条投递方授权，实际：{}'.format(policy.get('PolicyDocument'))

    assert t.get('Outputs', {}).get('MediaBucketName') == {'Value': {'Ref': 'MediaBucket'}}, \
        '输出 MediaBucketName 不符：{}'.format(t.get('Outputs', {}).get('MediaBucketName'))


@register('（支撑）任务角色只能读、写、删图片桶里的对象，列举只限收件前缀')
def test_task_role_object_access_only():
    t = _load_base()
    role = t.get('Resources', {}).get('TaskRole', {})
    assert role.get('Type') == 'AWS::IAM::Role', '缺任务角色 TaskRole'
    assert role['Properties'] == {
        'AssumeRolePolicyDocument': {'Version': '2012-10-17', 'Statement': [{
            'Effect': 'Allow',
            'Principal': {'Service': 'ecs-tasks.amazonaws.com'},
            'Action': 'sts:AssumeRole',
        }]},
        'Policies': [{'PolicyName': 'media-objects', 'PolicyDocument': {
            'Version': '2012-10-17', 'Statement': [{
                'Effect': 'Allow',
                'Action': ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
                'Resource': {'Fn::Sub': '${MediaBucket.Arn}/*'},
            }, {
                'Effect': 'Allow',
                'Action': 's3:ListBucket',
                'Resource': {'Fn::GetAtt': 'MediaBucket.Arn'},
                'Condition': {'StringEquals': {'s3:prefix': 'inbox/'}},
            }]}}],
    }, '任务角色属性不符：{}'.format(role['Properties'])

    assert t.get('Outputs', {}).get('TaskRoleArn') == {
        'Value': {'Fn::GetAtt': 'TaskRole.Arn'},
        'Export': {'Name': {'Fn::Sub': '${ProjectName}-base-TaskRoleArn'}},
    }, '输出 TaskRoleArn 不符：{}'.format(t.get('Outputs', {}).get('TaskRoleArn'))


# ---------------------------------------------------------------------------
# app.yaml 测试
# ---------------------------------------------------------------------------

def _load_app():
    return load_template('app')


def _get_task_def(t):
    """返回模板里唯一的 ECS 任务定义属性字典。"""
    tds = resources_by_type(t, 'AWS::ECS::TaskDefinition')
    assert tds, 'app.yaml 里未找到 AWS::ECS::TaskDefinition 资源'
    return list(tds.values())[0].get('Properties', {})


def _get_service(t):
    """返回模板里唯一的 ECS 服务属性字典。"""
    svcs = resources_by_type(t, 'AWS::ECS::Service')
    assert svcs, 'app.yaml 里未找到 AWS::ECS::Service 资源'
    return list(svcs.values())[0].get('Properties', {})


def _get_web_container(td_props):
    """从任务定义属性里取 web 容器定义。"""
    containers = td_props.get('ContainerDefinitions', [])
    web = [c for c in containers if c.get('Name') == 'web']
    assert web, '任务定义里未找到名为 web 的容器'
    return web[0]


@register('发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本')
def test_app_circuit_breaker_and_deployment_config():
    t = _load_app()
    svc = _get_service(t)

    dc = svc.get('DeploymentConfiguration', {})
    assert dc.get('MinimumHealthyPercent') == 100, \
        'MinimumHealthyPercent 应为 100，实际：{}'.format(dc.get('MinimumHealthyPercent'))
    assert dc.get('MaximumPercent') == 200, \
        'MaximumPercent 应为 200，实际：{}'.format(dc.get('MaximumPercent'))

    cb = dc.get('DeploymentCircuitBreaker', {})
    assert cb.get('Enable') is True, \
        'DeploymentCircuitBreaker.Enable 应为 true，实际：{}'.format(cb.get('Enable'))
    assert cb.get('Rollback') is True, \
        'DeploymentCircuitBreaker.Rollback 应为 true，实际：{}'.format(cb.get('Rollback'))

    assert svc.get('HealthCheckGracePeriodSeconds') == 180, \
        'HealthCheckGracePeriodSeconds 应为 180，实际：{}'.format(
            svc.get('HealthCheckGracePeriodSeconds'))


@register('发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 发布成功')
def test_app_image_loadbalancer_cluster():
    t = _load_app()
    td = _get_task_def(t)
    svc = _get_service(t)
    web = _get_web_container(td)

    # 镜像：Fn::Sub 列表形式，含导入的 WebRepositoryUri 和 ${WebImageTag}
    image = web.get('Image')
    assert isinstance(image, dict) and 'Fn::Sub' in image, \
        '容器镜像应为 Fn::Sub，实际：{}'.format(image)
    sub_val = image['Fn::Sub']
    assert isinstance(sub_val, list) and len(sub_val) == 2, \
        'Fn::Sub 应为二元列表，实际：{}'.format(sub_val)
    sub_tpl, sub_vars = sub_val
    assert '${WebImageTag}' in sub_tpl, \
        'Fn::Sub 模板应含 ${WebImageTag}，实际：{}'.format(sub_tpl)
    # sub_vars 里有一个变量引用 curryxu-blog-base-WebRepositoryUri 导出
    assert isinstance(sub_vars, dict), 'Fn::Sub 变量应为映射，实际：{}'.format(sub_vars)
    has_import = any(
        v == {'Fn::ImportValue': 'curryxu-blog-base-WebRepositoryUri'}
        for v in sub_vars.values()
    )
    assert has_import, \
        'Fn::Sub 变量里应有 ImportValue curryxu-blog-base-WebRepositoryUri，实际：{}'.format(sub_vars)

    # LoadBalancers 恰有一项
    lbs = svc.get('LoadBalancers', [])
    assert len(lbs) == 1, '服务 LoadBalancers 应恰有 1 项，实际 {} 项'.format(len(lbs))
    lb = lbs[0]
    assert lb.get('ContainerName') == 'web', \
        'LoadBalancers[0].ContainerName 应为 web，实际：{}'.format(lb.get('ContainerName'))
    assert lb.get('ContainerPort') == 3000, \
        'LoadBalancers[0].ContainerPort 应为 3000，实际：{}'.format(lb.get('ContainerPort'))
    assert lb.get('TargetGroupArn') == {'Fn::ImportValue': 'curryxu-blog-base-WebTargetGroupArn'}, \
        'LoadBalancers[0].TargetGroupArn 应为 ImportValue curryxu-blog-base-WebTargetGroupArn，实际：{}'.format(
            lb.get('TargetGroupArn'))

    # Cluster 来自参数 ClusterName
    assert svc.get('Cluster') == {'Ref': 'ClusterName'}, \
        'Service.Cluster 应为 Ref ClusterName，实际：{}'.format(svc.get('Cluster'))


@register('站点监听所有网络接口 / 任务运行配置显式要求监听所有接口')
def test_app_listens_on_all_interfaces():
    t = _load_app()
    td = _get_task_def(t)
    web = _get_web_container(td)

    # ECS 运行时会把 HOSTNAME 设成容器主机名并盖过镜像里的默认值，所以必须由任务定义直接给出字面值
    env = web.get('Environment', [])
    host_envs = [e for e in env if e.get('Name') == 'HOSTNAME']
    assert host_envs, '容器环境变量里未找到 HOSTNAME'
    assert host_envs[0].get('Value') == '0.0.0.0', \
        "HOSTNAME 的值应为字符串 '0.0.0.0'，实际：{!r}".format(host_envs[0].get('Value'))


@register('（支撑）任务定义没有密钥与认证配置')
def test_app_no_secrets_no_auth_config():
    t = _load_app()
    web = _get_web_container(_get_task_def(t))

    assert 'Secrets' not in web, \
        '容器定义里不应有 Secrets，实际：{}'.format(web.get('Secrets'))

    env_names = sorted(e.get('Name') for e in web.get('Environment', []))
    assert env_names == ['API_INTERNAL_URL', 'HOSTNAME', 'NODE_ENV'], \
        '环境变量应恰好是 API_INTERNAL_URL、HOSTNAME、NODE_ENV，实际：{}'.format(env_names)

    params = t.get('Parameters', {})
    for name in ('AuthServiceKeySecretArn', 'SiteOrigin', 'AuthApiBaseUrl', 'TrustedProxyHops'):
        assert name not in params, 'app.yaml 不应再有参数 {}'.format(name)


@register('站点任务只接受来自负载均衡的连接 / 公网直连站点任务失败')
def test_app_service_network_config():
    t = _load_app()
    svc = _get_service(t)

    net = svc.get('NetworkConfiguration', {}).get('AwsvpcConfiguration', {})

    # SecurityGroups 是导入的 WebTaskSecurityGroupId
    sgs = net.get('SecurityGroups', [])
    assert len(sgs) == 1, 'SecurityGroups 应有 1 项，实际 {} 项'.format(len(sgs))
    assert sgs[0] == {'Fn::ImportValue': 'curryxu-blog-base-WebTaskSecurityGroupId'}, \
        'SecurityGroups[0] 应为 ImportValue curryxu-blog-base-WebTaskSecurityGroupId，实际：{}'.format(
            sgs[0])

    # AssignPublicIp 为 ENABLED
    assert net.get('AssignPublicIp') == 'ENABLED', \
        'AssignPublicIp 应为 ENABLED，实际：{}'.format(net.get('AssignPublicIp'))

    # Subnets：恰好两项，分别为 Select [0, SubnetIds] 和 Select [1, SubnetIds]
    subnets = net.get('Subnets', [])
    assert len(subnets) == 2, 'Subnets 应为 2 项，实际 {} 项'.format(len(subnets))
    assert subnets[0] == {'Fn::Select': [0, {'Ref': 'SubnetIds'}]}, \
        'Subnets[0] 应为 Select [0, SubnetIds]，实际：{}'.format(subnets[0])
    assert subnets[1] == {'Fn::Select': [1, {'Ref': 'SubnetIds'}]}, \
        'Subnets[1] 应为 Select [1, SubnetIds]，实际：{}'.format(subnets[1])


@register('（支撑）ARM64、规格与健康检查')
def test_app_arm64_specs_healthcheck():
    t = _load_app()
    td = _get_task_def(t)
    params = t.get('Parameters', {})
    web = _get_web_container(td)

    # RuntimePlatform.CpuArchitecture = ARM64
    rp = td.get('RuntimePlatform', {})
    assert rp.get('CpuArchitecture') == 'ARM64', \
        'RuntimePlatform.CpuArchitecture 应为 ARM64，实际：{}'.format(rp.get('CpuArchitecture'))

    # Cpu 和 Memory 来自参数，默认 '256' 和 '1024'
    assert td.get('Cpu') == {'Ref': 'WebCpu'}, \
        'TaskDefinition.Cpu 应为 Ref WebCpu，实际：{}'.format(td.get('Cpu'))
    assert td.get('Memory') == {'Ref': 'WebMemory'}, \
        'TaskDefinition.Memory 应为 Ref WebMemory，实际：{}'.format(td.get('Memory'))
    assert 'WebCpu' in params, '参数 WebCpu 不存在'
    assert params['WebCpu'].get('Default') == '256', \
        "WebCpu 默认值应为 '256'，实际：{!r}".format(params['WebCpu'].get('Default'))
    assert 'WebMemory' in params, '参数 WebMemory 不存在'
    assert params['WebMemory'].get('Default') == '1024', \
        "WebMemory 默认值应为 '1024'，实际：{!r}".format(params['WebMemory'].get('Default'))

    # 容器健康检查访问 http://127.0.0.1:3000/healthz
    hc = web.get('HealthCheck', {})
    cmd = hc.get('Command', [])
    assert any('http://127.0.0.1:3000/healthz' in str(c) for c in cmd), \
        '容器健康检查命令应访问 http://127.0.0.1:3000/healthz，实际：{}'.format(cmd)



# ---------------------------------------------------------------------------
# app.yaml：后端容器
# ---------------------------------------------------------------------------

def _get_api_container(td_props):
    """取 api 容器定义；它必须整体包在 Fn::If [HasApi, 容器, AWS::NoValue] 里。"""
    wrapped = [c['Fn::If'] for c in td_props.get('ContainerDefinitions', []) if 'Fn::If' in c]
    assert len(wrapped) == 1, '应恰有 1 个带条件的容器，实际 {} 个'.format(len(wrapped))
    condition, api, otherwise = wrapped[0]
    assert condition == 'HasApi', '条件应为 HasApi，实际：{}'.format(condition)
    assert otherwise == {'Ref': 'AWS::NoValue'}, \
        '条件不成立时应为 AWS::NoValue，实际：{}'.format(otherwise)
    assert api.get('Name') == 'api', '带条件的容器应名为 api，实际：{}'.format(api.get('Name'))
    return api


@register('发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 后端起不来时保持旧版本')
def test_app_api_container_essential_with_healthcheck():
    t = _load_app()
    td = _get_task_def(t)
    params = t.get('Parameters', {})

    for name in ('ApiImageTag', 'ApiRepositoryUri', 'ApiLogGroupName', 'DbHost', 'DbSecretArn'):
        assert params.get(name, {}).get('Type') == 'String', '参数 {} 应为 String'.format(name)
    for name in ('ApiImageTag', 'ApiRepositoryUri', 'DbHost', 'DbSecretArn'):
        assert params[name].get('Default') == '', "参数 {} 默认值应为 ''".format(name)
    # 日志组名有非空默认值：cfn-lint 会拿默认值校验日志组名（不看 HasApi）。必须与 base 栈里的日志组一致
    api_group = _load_base()['Resources']['ApiLogGroup']['Properties']['LogGroupName']
    assert params['ApiLogGroupName'].get('Default') == api_group, \
        'ApiLogGroupName 默认值应等于 base.yaml 的后端日志组名 {}，实际：{!r}'.format(
            api_group, params['ApiLogGroupName'].get('Default'))
    has_api = t.get('Conditions', {}).get('HasApi')
    assert has_api == {'Fn::Not': [{'Fn::Equals': [{'Ref': 'ApiImageTag'}, '']}]}, \
        'HasApi 应为 ApiImageTag 非空，实际：{}'.format(has_api)

    assert len(td.get('ContainerDefinitions', [])) == 2, '任务定义应有 web 与 api 两个容器'
    api = _get_api_container(td)
    assert api.get('Essential') is True, 'api 容器应为 Essential'
    assert api.get('Image') == {'Fn::Sub': '${ApiRepositoryUri}:${ApiImageTag}'}, \
        'api 镜像不符：{}'.format(api.get('Image'))

    hc = dict(api.get('HealthCheck', {}))
    cmd = hc.pop('Command', [])
    assert hc == {'Interval': 30, 'Timeout': 5, 'Retries': 3, 'StartPeriod': 60}, \
        'api 健康检查时间参数不符：{}'.format(hc)
    assert cmd == [
        'CMD-SHELL',
        'python -c "import urllib.request; '
        'urllib.request.urlopen(\'http://127.0.0.1:8000/healthz\')"',
    ], 'api 健康检查命令不符：{}'.format(cmd)
    assert 'readyz' not in str(cmd), '健康检查不应依赖数据库（readyz）'

    assert api.get('LogConfiguration') == {
        'LogDriver': 'awslogs',
        'Options': {
            'awslogs-group': {'Ref': 'ApiLogGroupName'},
            'awslogs-region': {'Ref': 'AWS::Region'},
            'awslogs-stream-prefix': 'api',
        },
    }, 'api 日志配置不符：{}'.format(api.get('LogConfiguration'))


@register('站点任务只接受来自负载均衡的连接 / 公网直连后端端口失败')
def test_app_api_listens_on_loopback_only():
    api = _get_api_container(_get_task_def(_load_app()))
    assert api.get('Command') == [
        'uvicorn', 'app.main:create_app', '--factory', '--host', '127.0.0.1', '--port', '8000',
    ], 'api 启动命令应只监听 127.0.0.1，实际：{}'.format(api.get('Command'))
    assert 'PortMappings' not in api, 'api 容器不应声明端口映射：{}'.format(api.get('PortMappings'))


@register('后端只经校验证书的加密连接访问线上数据库 / api 容器的环境变量与密钥恰为这些')
def test_app_api_environment_and_secrets_exact():
    api = _get_api_container(_get_task_def(_load_app()))

    def by_name(entry):
        return entry['Name']

    # 完整集合：多出 DB_SSLMODE 或 DATABASE_URL 之类的项必须失败
    assert sorted(api.get('Environment', []), key=by_name) == [
        {'Name': 'APP_ENV', 'Value': 'production'},
        {'Name': 'AUTHOR_PROFILES_ENABLED', 'Value': {'Ref': 'AuthorProfilesEnabled'}},
        {'Name': 'CORS_ALLOW_ORIGIN', 'Value': 'https://curryxu.com'},
        {'Name': 'DB_HOST', 'Value': {'Ref': 'DbHost'}},
        {'Name': 'DB_NAME', 'Value': 'blog'},
        {'Name': 'DB_PORT', 'Value': '5432'},
        {'Name': 'MEDIA_BUCKET', 'Value': {'Ref': 'MediaBucketName'}},
        {'Name': 'OPEN_WRITING_ENABLED', 'Value': {'Ref': 'OpenWritingEnabled'}},
        {'Name': 'REACTIONS_ENABLED', 'Value': 'true'},
        {'Name': 'VIEW_COUNT_ENABLED', 'Value': 'true'},
    ], 'api 环境变量不符：{}'.format(api.get('Environment'))
    assert sorted(api.get('Secrets', []), key=lambda e: e.get('Name', '')) == [
        # 条件项没有 Name，排在最前
        {'Fn::If': ['HasAuthor',
                    {'Name': 'AUTHOR_ACCOUNT_ID', 'ValueFrom': {'Ref': 'AuthorParameterArn'}},
                    {'Ref': 'AWS::NoValue'}]},
        {'Name': 'DB_PASSWORD', 'ValueFrom': {'Fn::Sub': '${DbSecretArn}:password::'}},
        {'Name': 'DB_USER', 'ValueFrom': {'Fn::Sub': '${DbSecretArn}:username::'}},
    ], 'api 密钥不符：{}'.format(api.get('Secrets'))
    assert 'EnvironmentFiles' not in api, 'api 容器不应从环境文件注入变量'


@register('线上保持开启作者资料 / 应用栈参数只取 true 或 false，默认开启')
def test_app_author_profiles_switch():
    param = dict(_load_app().get('Parameters', {}).get('AuthorProfilesEnabled', {}))
    param.pop('Description', None)
    assert param == {'Type': 'String', 'AllowedValues': ['true', 'false'], 'Default': 'true'}, \
        '参数 AuthorProfilesEnabled 不符：{}'.format(param)


@register('线上站点打开开放写作 / 应用栈参数只取 true 或 false，默认开启')
def test_app_open_writing_switch():
    param = dict(_load_app().get('Parameters', {}).get('OpenWritingEnabled', {}))
    param.pop('Description', None)
    assert param == {'Type': 'String', 'AllowedValues': ['true', 'false'], 'Default': 'true'}, \
        '参数 OpenWritingEnabled 不符：{}'.format(param)


@register('站点任务只接受来自负载均衡的连接 / 站点把接口请求发给任务内的回环地址')
def test_app_web_environment_exact():
    web = _get_web_container(_get_task_def(_load_app()))
    env = sorted(web.get('Environment', []), key=lambda e: e['Name'])
    assert env == [
        {'Name': 'API_INTERNAL_URL', 'Value': 'http://127.0.0.1:8000'},
        {'Name': 'HOSTNAME', 'Value': '0.0.0.0'},
        {'Name': 'NODE_ENV', 'Value': 'production'},
    ], 'web 环境变量不符：{}'.format(env)


@register('后端进程退出后原地恢复 / 后端进程退出后原地恢复__只给后端开容器重启策略')
def test_app_restart_policy_only_api():
    td = _get_task_def(_load_app())
    api = _get_api_container(td)
    web = _get_web_container(td)

    assert api.get('RestartPolicy') == {'Enabled': True, 'RestartAttemptPeriod': 60}, \
        'api RestartPolicy 不符：{}'.format(api.get('RestartPolicy'))
    assert api.get('Essential') is True, 'api 容器应为 Essential'
    assert api.get('HealthCheck'), 'api 容器应有 HealthCheck'
    assert 'RestartPolicy' not in web, 'web 容器不应有 RestartPolicy'
    assert web.get('Essential') is True, 'web 容器应为 Essential'


@register('发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 后端起不来时保持旧版本__站点等后端健康后才启动')
def test_app_web_depends_on_healthy_api():
    td = _get_task_def(_load_app())
    api = _get_api_container(td)
    web = _get_web_container(td)

    assert web.get('DependsOn') == {'Fn::If': [
        'HasApi',
        [{'ContainerName': 'api', 'Condition': 'HEALTHY'}],
        {'Ref': 'AWS::NoValue'},
    ]}, 'web 的 DependsOn 应为：HasApi 时只依赖 api/HEALTHY，否则没有，实际：{}'.format(web.get('DependsOn'))
    assert 'DependsOn' not in api, 'api 不应依赖 web：{}'.format(api.get('DependsOn'))


@register('作者配置缺失时一律拒绝 / 应用栈只在参数 ARN 非空时注入账号编号')
def test_app_author_parameter_condition():
    t = _load_app()
    param = dict(t.get('Parameters', {}).get('AuthorParameterArn', {}))
    param.pop('Description', None)
    assert param == {'Type': 'String', 'Default': ''}, '参数 AuthorParameterArn 不符：{}'.format(param)
    condition = t.get('Conditions', {}).get('HasAuthor')
    assert condition == {'Fn::Not': [{'Fn::Equals': [{'Ref': 'AuthorParameterArn'}, '']}]}, \
        'HasAuthor 应为 AuthorParameterArn 非空，实际：{}'.format(condition)


@register('（支撑）应用栈只在任务角色 ARN 非空时带任务角色')
def test_app_task_role_condition():
    t = _load_app()
    for name in ('TaskRoleArn', 'MediaBucketName'):
        param = dict(t.get('Parameters', {}).get(name, {}))
        param.pop('Description', None)
        assert param == {'Type': 'String', 'Default': ''}, '参数 {} 不符：{}'.format(name, param)
    condition = t.get('Conditions', {}).get('HasTaskRole')
    assert condition == {'Fn::Not': [{'Fn::Equals': [{'Ref': 'TaskRoleArn'}, '']}]}, \
        'HasTaskRole 应为 TaskRoleArn 非空，实际：{}'.format(condition)
    td = _get_task_def(t)
    assert td.get('TaskRoleArn') == {'Fn::If': [
        'HasTaskRole', {'Ref': 'TaskRoleArn'}, {'Ref': 'AWS::NoValue'},
    ]}, '任务定义的 TaskRoleArn 不符：{}'.format(td.get('TaskRoleArn'))


# ---------------------------------------------------------------------------
# migrate.yaml 测试
# ---------------------------------------------------------------------------

def _get_migrate_task_def():
    t = load_template('migrate')
    tds = resources_by_type(t, 'AWS::ECS::TaskDefinition')
    assert len(t.get('Resources', {})) == 1 and len(tds) == 1, \
        '迁移栈应只含一个任务定义，实际资源：{}'.format(list(t.get('Resources', {})))
    return t, list(tds.values())[0]['Properties']


@register('数据库迁移先于应用发布 / 迁移成功后更新应用__迁移任务定义')
def test_migrate_task_definition():
    t, td = _get_migrate_task_def()

    assert td.get('Family') == 'curryxu-blog-migrate', 'Family 不符：{}'.format(td.get('Family'))
    assert td.get('RequiresCompatibilities') == ['FARGATE']
    assert td.get('NetworkMode') == 'awsvpc'
    assert (str(td.get('Cpu')), str(td.get('Memory'))) == ('256', '512'), \
        '规格应为 256/512，实际：{}/{}'.format(td.get('Cpu'), td.get('Memory'))
    assert td.get('RuntimePlatform') == {'CpuArchitecture': 'ARM64', 'OperatingSystemFamily': 'LINUX'}
    assert td.get('ExecutionRoleArn') == {'Ref': 'ExecutionRoleArn'}
    assert 'TaskRoleArn' not in td, '迁移任务不应有任务角色'

    containers = td.get('ContainerDefinitions', [])
    assert len(containers) == 1, '应只有一个容器，实际 {} 个'.format(len(containers))
    c = containers[0]
    assert c.get('Essential') is True
    assert c.get('Image') == {'Fn::Sub': '${RepositoryUri}:${ImageTag}'}, \
        '镜像不符：{}'.format(c.get('Image'))
    assert c.get('Command') == ['alembic', 'upgrade', 'head'], '命令不符：{}'.format(c.get('Command'))
    assert c.get('LogConfiguration') == {
        'LogDriver': 'awslogs',
        'Options': {
            'awslogs-group': {'Ref': 'LogGroupName'},
            'awslogs-region': {'Ref': 'AWS::Region'},
            'awslogs-stream-prefix': 'migrate',
        },
    }, '日志配置不符：{}'.format(c.get('LogConfiguration'))

    for name in ('RepositoryUri', 'ImageTag', 'ExecutionRoleArn', 'LogGroupName', 'DbHost', 'DbSecretArn'):
        assert t.get('Parameters', {}).get(name, {}).get('Type') == 'String', \
            '参数 {} 应为 String'.format(name)
    assert t.get('Outputs', {}).get('TaskDefinitionArn', {}).get('Value') == \
        {'Ref': list(t['Resources'])[0]}, '输出 TaskDefinitionArn 应为任务定义的 Ref'
    assert 'Fn::ImportValue' not in json.dumps(t), '迁移栈不应导入其他栈的导出（D7）'


@register('后端只经校验证书的加密连接访问线上数据库 / 迁移任务的环境变量与密钥恰为这些')
def test_migrate_environment_and_secrets_exact():
    _, td = _get_migrate_task_def()
    c = td['ContainerDefinitions'][0]

    def by_name(entry):
        return entry['Name']

    assert sorted(c.get('Environment', []), key=by_name) == [
        {'Name': 'APP_ENV', 'Value': 'production'},
        {'Name': 'DB_HOST', 'Value': {'Ref': 'DbHost'}},
        {'Name': 'DB_NAME', 'Value': 'blog'},
        {'Name': 'DB_PORT', 'Value': '5432'},
        {'Name': 'PGCONNECT_TIMEOUT', 'Value': '10'},
        {'Name': 'PGOPTIONS', 'Value': '-c lock_timeout=30s -c statement_timeout=300s'},
    ], '迁移环境变量不符：{}'.format(c.get('Environment'))
    assert sorted(c.get('Secrets', []), key=by_name) == [
        {'Name': 'DB_PASSWORD', 'ValueFrom': {'Fn::Sub': '${DbSecretArn}:password::'}},
        {'Name': 'DB_USER', 'ValueFrom': {'Fn::Sub': '${DbSecretArn}:username::'}},
    ], '迁移密钥不符：{}'.format(c.get('Secrets'))
    assert 'EnvironmentFiles' not in c


# ---------------------------------------------------------------------------
# ci.yaml 测试
# ---------------------------------------------------------------------------

def _load_ci():
    return load_template('ci')


def _get_ci_role(t):
    """返回模板里唯一的 IAM Role（CI 角色）资源字典。"""
    roles = resources_by_type(t, 'AWS::IAM::Role')
    assert roles, 'ci.yaml 里未找到 AWS::IAM::Role 资源'
    assert len(roles) == 1, \
        'ci.yaml 里应只有一个 IAM Role，实际 {} 个：{}'.format(len(roles), list(roles.keys()))
    return list(roles.values())[0]


def _get_all_statements(role):
    """从角色内联策略中取所有 Statement 列表。"""
    stmts = []
    for policy in role.get('Properties', {}).get('Policies', []):
        stmts.extend(policy.get('PolicyDocument', {}).get('Statement', []))
    return stmts


def _all_actions_flat(stmts):
    """把所有 Statement 里的 Action 展开成扁平列表（全大写）。"""
    actions = []
    for s in stmts:
        a = s.get('Action', [])
        if isinstance(a, str):
            a = [a]
        actions.extend(a)
    return [x.upper() for x in actions]


def _assert_no_secrets_actions(actions, where):
    """actions 须是 _all_actions_flat 的结果；通配 * 也会带上密钥权限，一并禁止。"""
    bad = [a for a in actions if a == '*' or a.startswith('SECRETSMANAGER:')]
    assert not bad, '{} 不应有密钥权限，实际：{}'.format(where, bad)


@register('（支撑）CI 角色没有 IAM 写与任何密钥权限')
def test_ci_no_iam_write_no_secrets():
    t = _load_ci()
    role = _get_ci_role(t)
    stmts = _get_all_statements(role)
    all_actions = _all_actions_flat(stmts)

    # 1. 没有 iam:Create/Put/Attach/Update/Delete 动作
    forbidden_prefixes = [
        'IAM:CREATE', 'IAM:PUT', 'IAM:ATTACH', 'IAM:UPDATE', 'IAM:DELETE',
    ]
    for action in all_actions:
        for pfx in forbidden_prefixes:
            assert not action.startswith(pfx), \
                'ci.yaml 策略包含禁止的 IAM 写动作 {}（前缀 {}）'.format(action, pfx)

    # 2. 没有任何 secretsmanager: 动作
    _assert_no_secrets_actions(all_actions, 'ci.yaml CI 角色')

    # 3. 没有以 elasticloadbalancing: 开头的写动作（Describe* 除外）
    for action in all_actions:
        if action.startswith('ELASTICLOADBALANCING:') and not action.startswith('ELASTICLOADBALANCING:DESCRIBE'):
            raise AssertionError(
                'ci.yaml 策略包含 ELB 写动作 {}（只允许 Describe*）'.format(action))

    # 4. 没有对 curryxu-blog-base 的 UpdateStack 或 CreateChangeSet
    for s in stmts:
        a = s.get('Action', [])
        if isinstance(a, str):
            a = [a]
        a_upper = [x.upper() for x in a]
        if 'CLOUDFORMATION:UPDATESTACK' in a_upper or 'CLOUDFORMATION:CREATECHANGESET' in a_upper:
            resources = s.get('Resource', [])
            if isinstance(resources, str):
                resources = [resources]
            for r in resources:
                r_str = str(r)
                assert 'curryxu-blog-base' not in r_str, \
                    'UpdateStack/CreateChangeSet 不应包含 curryxu-blog-base 栈资源：{}'.format(r_str)

    # 5. 没有 ECS 服务写动作（UpdateService）资源为 *
    write_service_actions = {
        'ECS:UPDATESERVICE', 'ECS:DELETESERVICE', 'ECS:STOPSERVICEDEPLOYMENT',
    }
    for s in stmts:
        a = s.get('Action', [])
        if isinstance(a, str):
            a = [a]
        a_upper = set(x.upper() for x in a)
        if a_upper & write_service_actions:
            resources = s.get('Resource', [])
            if isinstance(resources, str):
                resources = [resources]
            for r in resources:
                assert r != '*', \
                    'ECS 服务写动作不应使用 Resource: * （实际：{}）'.format(a)


@register('（支撑）CI 角色 PassRole 只给 ECS 任务')
def test_ci_passrole_limited():
    t = _load_ci()
    role = _get_ci_role(t)
    stmts = _get_all_statements(role)

    passrole_stmts = []
    for s in stmts:
        a = s.get('Action', [])
        if isinstance(a, str):
            a = [a]
        if any(x.upper() == 'IAM:PASSROLE' for x in a):
            passrole_stmts.append(s)

    assert passrole_stmts, 'ci.yaml 策略里未找到 iam:PassRole 语句'
    assert len(passrole_stmts) == 1, \
        '期望 1 条 PassRole 语句，实际 {} 条'.format(len(passrole_stmts))

    s = passrole_stmts[0]
    resources = s.get('Resource', [])
    if isinstance(resources, str):
        resources = [resources]

    # 资源不能是 *
    assert resources != ['*'] and resources != '*', \
        'iam:PassRole 资源不应为 *'

    # 资源应为 ImportValue curryxu-blog-base-ExecutionRoleArn
    expected_import = {'Fn::ImportValue': 'curryxu-blog-base-ExecutionRoleArn'}
    has_import = any(r == expected_import for r in resources)
    assert has_import, \
        'iam:PassRole 资源应含 ImportValue curryxu-blog-base-ExecutionRoleArn，实际：{}'.format(resources)

    # 条件 iam:PassedToService = ecs-tasks.amazonaws.com
    cond = s.get('Condition', {})
    passed_to = None
    for cond_op in cond.values():
        if isinstance(cond_op, dict):
            passed_to = cond_op.get('iam:PassedToService')
    assert passed_to == 'ecs-tasks.amazonaws.com', \
        'PassRole 条件 iam:PassedToService 应为 ecs-tasks.amazonaws.com，实际：{}'.format(passed_to)


@register('（支撑）CI 角色 PassRole 恰为执行角色与任务角色，只读 IAM 调用也恰为这两个角色')
def test_ci_passrole_includes_task_role():
    execution = {'Fn::ImportValue': 'curryxu-blog-base-ExecutionRoleArn'}
    task = {'Fn::ImportValue': 'curryxu-blog-base-TaskRoleArn'}
    found = _ci_statements_with('iam:PassRole')
    assert len(found) == 1, 'PassRole 应恰有 1 条语句，实际 {} 条'.format(len(found))
    assert found[0].get('Resource') == [execution, task], \
        'PassRole 资源应恰为两个角色，实际：{}'.format(found[0].get('Resource'))
    reads = _ci_statements_with('iam:GetRole')
    assert len(reads) == 1 and reads[0].get('Resource') == [execution, task], \
        '只读 IAM 调用应恰为两个角色，实际：{}'.format(reads)
    assert reads[0].get('Action') == ['iam:GetRole', 'iam:GetRolePolicy',
                                      'iam:ListAttachedRolePolicies', 'iam:ListRolePolicies'], \
        '只读 IAM 动作应恰为 4 个，实际：{}'.format(reads[0].get('Action'))


@register('（支撑）CI 角色信任策略 sub 和 aud 正确')
def test_ci_trust_policy_conditions():
    t = _load_ci()
    role = _get_ci_role(t)
    props = role.get('Properties', {})

    assume_doc = props.get('AssumeRolePolicyDocument', {})
    stmts = assume_doc.get('Statement', [])
    assert stmts, '信任策略里没有 Statement'

    oidc_stmts = [
        s for s in stmts
        if s.get('Action') == 'sts:AssumeRoleWithWebIdentity'
    ]
    assert oidc_stmts, '信任策略里未找到 sts:AssumeRoleWithWebIdentity 语句'

    s = oidc_stmts[0]
    cond = s.get('Condition', {})

    # aud = sts.amazonaws.com
    string_equals = cond.get('StringEquals', {})
    aud = string_equals.get('token.actions.githubusercontent.com:aud')
    assert aud == 'sts.amazonaws.com', \
        '信任策略 aud 应为 sts.amazonaws.com，实际：{}'.format(aud)

    # sub = Ref GitHubSubject
    sub = string_equals.get('token.actions.githubusercontent.com:sub')
    assert sub == {'Ref': 'GitHubSubject'}, \
        '信任策略 sub 应为 Ref GitHubSubject，实际：{}'.format(sub)

    # Principal.Federated = Ref GitHubOidcProviderArn
    principal = s.get('Principal', {})
    federated = principal.get('Federated')
    assert federated == {'Ref': 'GitHubOidcProviderArn'}, \
        '信任策略 Principal.Federated 应为 Ref GitHubOidcProviderArn，实际：{}'.format(federated)


@register('（支撑）ci.yaml 参数与输出')
def test_ci_parameters_and_outputs():
    t = _load_ci()
    params = t.get('Parameters', {})
    assert 'ProjectName' in params, 'ci.yaml 缺少 ProjectName 参数'
    assert 'GitHubOidcProviderArn' in params, 'ci.yaml 缺少 GitHubOidcProviderArn 参数'
    assert 'GitHubSubject' in params, 'ci.yaml 缺少 GitHubSubject 参数'

    outputs = t.get('Outputs', {})
    assert 'RoleArn' in outputs, 'ci.yaml 缺少 RoleArn 输出'


_MIGRATE_REQ = '数据库迁移先于应用发布 / 迁移成功后更新应用__CI '


def _ci_arn(suffix):
    """CI 策略里的 ARN 写法：'ecs:task/x' -> !Sub 'arn:…:ecs:区域:账号:task/x'。"""
    service, rest = suffix.split(':', 1)
    return {'Fn::Sub': 'arn:${AWS::Partition}:' + service + ':${AWS::Region}:${AWS::AccountId}:' + rest}


def _as_list(value):
    return value if isinstance(value, list) else [value]


def _ci_statements_with(action):
    stmts = _get_all_statements(_get_ci_role(_load_ci()))
    return [s for s in stmts if action in _as_list(s.get('Action', []))]


def _assert_covers(action, *arns):
    found = _ci_statements_with(action)
    assert found, 'CI 角色缺动作 {}'.format(action)
    resources = [r for s in found for r in _as_list(s.get('Resource', []))]
    for arn in arns:
        assert _ci_arn(arn) in resources, '{} 的资源应含 {}，实际：{}'.format(action, arn, resources)


def _assert_single_statement(action, resource, condition):
    found = _ci_statements_with(action)
    assert len(found) == 1, '{} 应恰有 1 条语句，实际 {} 条'.format(action, len(found))
    s = found[0]
    assert s.get('Effect') == 'Allow' and _as_list(s['Action']) == [action], \
        '语句应只允许 {}，实际：{}'.format(action, s)
    assert _as_list(s.get('Resource')) == [_ci_arn(resource)], \
        '{} 资源应只有 {}，实际：{}'.format(action, resource, s.get('Resource'))
    assert s.get('Condition') == condition, \
        '{} 条件应为 {}，实际：{}'.format(action, condition, s.get('Condition'))


def _cluster_condition():
    return {'ArnEquals': {'ecs:cluster': _ci_arn('ecs:cluster/mysecretary')}}


@register(_MIGRATE_REQ + '可推送两个镜像仓库')
def test_ci_ecr_two_repositories():
    for action in ('ecr:PutImage', 'ecr:DescribeImages'):
        found = _ci_statements_with(action)
        assert len(found) == 1, '{} 应恰有 1 条语句'.format(action)
        assert found[0]['Resource'] == [
            _ci_arn('ecr:repository/curryxu-blog-web'),
            _ci_arn('ecr:repository/curryxu-blog-api'),
        ], '{} 的仓库应恰为站点与后端两个，实际：{}'.format(action, found[0]['Resource'])


@register(_MIGRATE_REQ + '可部署并查询迁移栈')
def test_ci_migrate_stack_changesets_and_reads():
    for action in ('cloudformation:CreateChangeSet', 'cloudformation:ExecuteChangeSet',
                   'cloudformation:DescribeChangeSet', 'cloudformation:DeleteChangeSet',
                   'cloudformation:DescribeStacks', 'cloudformation:DescribeStackEvents'):
        _assert_covers(action, 'cloudformation:stack/curryxu-blog-migrate/*')


@register(_MIGRATE_REQ + '只能删除迁移栈')
def test_ci_delete_stack_only_migrate():
    _assert_single_statement('cloudformation:DeleteStack',
                             'cloudformation:stack/curryxu-blog-migrate/*', None)


@register(_MIGRATE_REQ + '可给迁移任务定义打标签')
def test_ci_tag_migrate_task_definition():
    _assert_covers('ecs:TagResource', 'ecs:task-definition/curryxu-blog-migrate:*')


@register(_MIGRATE_REQ + '只能在共用集群运行迁移任务定义')
def test_ci_run_task_scoped():
    _assert_single_statement('ecs:RunTask', 'ecs:task-definition/curryxu-blog-migrate:*',
                             _cluster_condition())


@register(_MIGRATE_REQ + '只能查询共用集群里的任务')
def test_ci_describe_tasks_scoped():
    _assert_single_statement('ecs:DescribeTasks', 'ecs:task/mysecretary/*', _cluster_condition())


@register(_MIGRATE_REQ + '只能在 RunTask 时给任务打标签')
def test_ci_tag_task_only_on_run_task():
    task_arn = _ci_arn('ecs:task/mysecretary/*')
    found = [s for s in _get_all_statements(_get_ci_role(_load_ci()))
             if task_arn in _as_list(s.get('Resource', [])) and
             'ecs:TagResource' in _as_list(s.get('Action', []))]
    assert len(found) == 1, '给任务打标签应恰有 1 条语句，实际 {} 条'.format(len(found))
    s = found[0]
    assert _as_list(s['Action']) == ['ecs:TagResource'] and _as_list(s['Resource']) == [task_arn], \
        '语句应只有对任务的 ecs:TagResource，实际：{}'.format(s)
    assert s.get('Condition') == {'StringEquals': {'ecs:CreateAction': 'RunTask'}}, \
        '条件应为 ecs:CreateAction=RunTask，实际：{}'.format(s.get('Condition'))


@register(_MIGRATE_REQ + '没有停任务与通配动作')
def test_ci_no_stop_task_no_wildcards():
    actions = _all_actions_flat(_get_all_statements(_get_ci_role(_load_ci())))
    assert 'ECS:STOPTASK' not in actions, 'CI 角色不应有 ecs:StopTask'
    wild = [a for a in actions if '*' in a]
    assert sorted(wild) == ['EC2:DESCRIBE*', 'ELASTICLOADBALANCING:DESCRIBE*'], \
        '通配动作只允许两个只读 Describe*，实际：{}'.format(wild)


def _assert_exact_statement(actions, resources):
    """actions 里每个动作都只出现在同一条无条件语句里，该语句的动作与资源恰为给定值。"""
    for action in actions:
        found = _ci_statements_with(action)
        assert len(found) == 1, '{} 应恰有 1 条语句，实际 {} 条'.format(action, len(found))
        s = found[0]
        assert s.get('Effect') == 'Allow' and sorted(_as_list(s['Action'])) == sorted(actions), \
            '语句动作应恰为 {}，实际：{}'.format(actions, s.get('Action'))
        assert _as_list(s.get('Resource')) == [_ci_arn(r) for r in resources], \
            '{} 资源应恰为 {}，实际：{}'.format(action, resources, s.get('Resource'))
        assert 'Condition' not in s, '{} 的语句不应有条件：{}'.format(action, s.get('Condition'))


@register(_MIGRATE_REQ + '变更集只限应用栈与迁移栈')
def test_ci_changeset_statement_exact():
    _assert_exact_statement(
        ['cloudformation:CreateChangeSet', 'cloudformation:ExecuteChangeSet',
         'cloudformation:DescribeChangeSet', 'cloudformation:DeleteChangeSet',
         'cloudformation:TagResource'],
        ['cloudformation:stack/curryxu-blog-app/*', 'cloudformation:stack/curryxu-blog-migrate/*'])


@register(_MIGRATE_REQ + '查栈只限三个博客栈')
def test_ci_read_stacks_statement_exact():
    _assert_exact_statement(
        ['cloudformation:DescribeStacks', 'cloudformation:DescribeStackEvents',
         'cloudformation:DescribeStackResources'],
        ['cloudformation:stack/curryxu-blog-app/*', 'cloudformation:stack/curryxu-blog-migrate/*',
         'cloudformation:stack/curryxu-blog-base/*'])


@register(_MIGRATE_REQ + '打标签只有两条限定语句')
def test_ci_tag_statements_exact():
    found = _ci_statements_with('ecs:TagResource')
    assert len(found) == 2, '含 ecs:TagResource 的语句应恰有 2 条，实际 {} 条'.format(len(found))
    stack_update = [s for s in found if 'Condition' not in s]
    assert len(stack_update) == 1, '无条件的打标签语句应恰有 1 条，实际 {} 条'.format(len(stack_update))
    s = stack_update[0]
    assert s.get('Effect') == 'Allow' and sorted(_as_list(s['Action'])) == \
        ['ecs:ListTagsForResource', 'ecs:TagResource', 'ecs:UntagResource'], \
        '语句动作不符：{}'.format(s.get('Action'))
    assert _as_list(s.get('Resource')) == [
        _ci_arn('ecs:service/mysecretary/curryxu-blog-web'),
        _ci_arn('ecs:task-definition/curryxu-blog-web:*'),
        _ci_arn('ecs:task-definition/curryxu-blog-migrate:*'),
    ], '打标签资源应恰为服务与两个任务定义族，实际：{}'.format(s.get('Resource'))


_CI_ALLOWED_ACTIONS = """
    ecr:GetAuthorizationToken ecr:BatchCheckLayerAvailability ecr:GetDownloadUrlForLayer
    ecr:BatchGetImage ecr:PutImage ecr:InitiateLayerUpload ecr:UploadLayerPart
    ecr:CompleteLayerUpload ecr:DescribeImages
    cloudformation:CreateChangeSet cloudformation:ExecuteChangeSet cloudformation:DescribeChangeSet
    cloudformation:DeleteChangeSet cloudformation:GetTemplateSummary cloudformation:DescribeStacks
    cloudformation:DescribeStackEvents cloudformation:DescribeStackResources cloudformation:DeleteStack
    cloudformation:TagResource
    ecs:RegisterTaskDefinition ecs:DeregisterTaskDefinition ecs:DescribeTaskDefinition
    ecs:UpdateService ecs:DescribeServices ecs:StopServiceDeployment ecs:DescribeClusters
    ecs:TagResource ecs:UntagResource ecs:ListTagsForResource ecs:RunTask ecs:DescribeTasks
    iam:PassRole iam:GetRole iam:GetRolePolicy iam:ListAttachedRolePolicies iam:ListRolePolicies
    ec2:Describe* elasticloadbalancing:Describe*
""".split()


@register(_MIGRATE_REQ + '角色的动作集合恰为清单')
def test_ci_action_set_exact():
    role = _get_ci_role(_load_ci())
    props = role['Properties']
    assert 'ManagedPolicyArns' not in props, 'CI 角色不应挂托管策略'
    stmts = _get_all_statements(role)
    for s in stmts:
        assert 'NotAction' not in s and 'NotResource' not in s, '不应使用 NotAction/NotResource：{}'.format(s)
    actual = {a for s in stmts for a in _as_list(s.get('Action', []))}
    extra, missing = actual - set(_CI_ALLOWED_ACTIONS), set(_CI_ALLOWED_ACTIONS) - actual
    assert not extra and not missing, '动作集合不符，多出 {}，缺少 {}'.format(sorted(extra), sorted(missing))


@register('登录凭据与账号编号不外泄 / CI 角色没有任何 SSM 权限')
def test_ci_no_ssm():
    actions = _all_actions_flat(_get_all_statements(_get_ci_role(_load_ci())))
    bad = [a for a in actions if a == '*' or a.startswith('SSM:')]
    assert not bad, 'CI 角色不应有 SSM 权限，实际：{}'.format(bad)


# ---------------------------------------------------------------------------
# 待审核提醒：日志计数与告警
# ---------------------------------------------------------------------------

_REMIND_REQ = '有新提交时提醒站长'
_SAFE_REQ = '提醒不影响网站与发布'
_REMIND_ALARM_NAME = 'curryxu-blog-review-waiting'


def _log_line(message, logger='app.content.posts.review', level='INFO'):
    """后端 JSON 日志的一行（apps/api/app/core/logging.py 的字段）。"""
    return json.dumps({'level': level, 'logger': logger, 'message': message,
                       'timestamp': '2027-01-01T00:00:00+00:00'}, ensure_ascii=False)


def _review_filter():
    res = _load_base().get('Resources', {}).get('ReviewSubmittedFilter')
    assert res, '没有 ReviewSubmittedFilter'
    assert res.get('Type') == 'AWS::Logs::MetricFilter', res.get('Type')
    return res['Properties']


def _review_alarm():
    res = _load_base().get('Resources', {}).get('AlarmReviewWaiting')
    assert res, '没有 AlarmReviewWaiting'
    assert res.get('Type') == 'AWS::CloudWatch::Alarm', res.get('Type')
    return res['Properties']


def _filter_matches(line):
    """按 CloudWatch 的 JSON 过滤式 { $.字段 = "值" } 求值；其他写法一律不认。"""
    pattern = _review_filter()['FilterPattern']
    parsed = re.fullmatch(r'\{ \$\.(\w+) = "([^"*%]+)" \}', pattern)
    assert parsed, '过滤式不是 { $.字段 = "值" }：' + pattern
    try:
        record = json.loads(line)
    except ValueError:
        return False
    return isinstance(record, dict) and record.get(parsed.group(1)) == parsed.group(2)


def _times_into_alarm(counts):
    """按模板里告警的取值逐分钟推算状态，返回进入告警的次数（每次发一封邮件）。

    counts 是逐分钟的提交次数；没有提交的分钟，计数上报 0。
    """
    a = _review_alarm()
    assert a['Statistic'] == 'Sum', a['Statistic']
    assert a['ComparisonOperator'] == 'GreaterThanOrEqualToThreshold', a['ComparisonOperator']
    assert a['Period'] % 60 == 0, a['Period']
    minutes = a['Period'] // 60
    times, alarming = 0, False
    for now in range(len(counts) + a['EvaluationPeriods'] * minutes):
        points = []
        for back in range(a['EvaluationPeriods']):
            end = now + 1 - back * minutes
            points.append(sum(counts[max(end - minutes, 0):max(end, 0)]))
        breaching = sum(p >= a['Threshold'] for p in points) >= a['DatapointsToAlarm']
        times += breaching and not alarming
        alarming = breaching
    return times


def _counts(*submitted_at, length=30):
    """在给定分钟各提交一次。"""
    return [submitted_at.count(minute) for minute in range(length)]


@register(_REMIND_REQ + ' / 有人提交')
def test_review_reminder_on_submit():
    f = _review_filter()
    a = _review_alarm()
    assert f['LogGroupName'] == {'Ref': 'ApiLogGroup'}, f['LogGroupName']
    assert _filter_matches(_log_line('review_submitted')), '约定的日志行没有命中过滤式'
    assert len(f['MetricTransformations']) == 1, f['MetricTransformations']
    m = f['MetricTransformations'][0]
    assert (m['MetricNamespace'], m['MetricName'], m['MetricValue']) == \
        ('curryxu-blog', 'ReviewSubmitted', '1'), m
    assert (a['Namespace'], a['MetricName']) == (m['MetricNamespace'], m['MetricName']), a
    assert 'Dimensions' not in m and 'Dimensions' not in a, '计数与告警都不带维度'
    assert a['AlarmName'] == _REMIND_ALARM_NAME, a['AlarmName']
    assert a['AlarmActions'] == [{'Ref': 'AlertTopicArn'}], a['AlarmActions']
    text = a['AlarmDescription']
    assert isinstance(text, str), '说明不能含引用：{}'.format(text)
    # 规格给的原句：写明后台在哪里，但不带协议、参数和任何提交内容
    assert text == ('有人提交了文章或资料，等你审核。这不是网站故障。请打开 blog.curryxu.com/write/admin 查看。'
                    ' Someone submitted a post or a profile for your review. This is not an outage.'
                    ' Open blog.curryxu.com/write/admin to see it.'), text
    assert not re.search(r'@|http|\d|\$\{|\{\{|[{}<>%]', text), '说明里有地址、数字或占位：' + text


@register(_REMIND_REQ + ' / 其他日志不触发')
def test_review_reminder_ignores_other_logs():
    trace = 'Traceback (most recent call last):\n  ValueError: review_submitted'
    others = [
        _log_line('10.0.0.1:5000 - "GET /api/v1/posts HTTP/1.1" 200', 'uvicorn.access'),
        _log_line('10.0.0.1:5000 - "GET /review_submitted HTTP/1.1" 404', 'uvicorn.access'),
        _log_line(trace, 'uvicorn.error', 'ERROR'),
        _log_line('started', logger='review_submitted'),
        _log_line('x review_submitted'),
        _log_line('review_submitted x'),
        _log_line('Review_Submitted'),
        'review_submitted',
    ]
    for line in others:
        assert not _filter_matches(line), '不该命中：' + line


@register(_REMIND_REQ + ' / 几分钟后又有人提交')
def test_review_reminder_again_after_minutes():
    assert _times_into_alarm(_counts(0, 5)) == 2, '相隔 5 分钟的两次提交应有两封邮件'
    # 每 4 分钟一次、持续 24 小时：每次都另发一封（design D3 的上限）
    every_four = _counts(*range(0, 24 * 60, 4), length=24 * 60)
    assert _times_into_alarm(every_four) == 360, _times_into_alarm(every_four)


@register(_REMIND_REQ + ' / 很短时间内连着提交')
def test_review_reminder_merges_bursts():
    assert _times_into_alarm(_counts(0, 0, 0)) == 1, '同一分钟三次提交应只有一封'
    assert _times_into_alarm(_counts(0, 2)) == 1, '相隔 2 分钟应合成一封'


@register(_REMIND_REQ + ' / 没有人提交')
def test_review_reminder_silent_without_submit():
    assert _times_into_alarm(_counts()) == 0, '没有提交不该进入告警'
    a = _review_alarm()
    assert 'OKActions' not in a, '恢复时不发信'
    assert 'InsufficientDataActions' not in a, '数据不足时不发信'
    assert a['TreatMissingData'] == 'notBreaching', a['TreatMissingData']
    m = _review_filter()['MetricTransformations'][0]
    assert m.get('DefaultValue') == 0, '没有匹配时应上报 0：{}'.format(m)


def _all_branches(entries):
    """环境变量与密钥条目，Fn::If 的两个分支都算；认不出的写法判失败。"""
    for entry in entries:
        if entry == {'Ref': 'AWS::NoValue'}:
            continue
        if 'Fn::If' in entry:
            yield from _all_branches(entry['Fn::If'][1:])
        else:
            assert 'Name' in entry, '认不出的环境变量条目：{}'.format(entry)
            yield entry


@register(_REMIND_REQ + ' / 有人提交__日志约定')
def test_review_log_wording():
    source = ''
    for path in glob.glob(os.path.join(REPO_ROOT, 'apps', 'api', 'app', '**', '*.py'),
                          recursive=True):
        with open(path, encoding='utf-8') as fh:
            source += fh.read()
    assert source, '没有读到后端源码'
    assert 'logger.info("review_submitted")' in source, \
        '后端应以 logger.info("review_submitted") 记录提交'
    assert 'review submitted' not in source, '带空格的写法匹配不到过滤式'
    td = _get_task_def(_load_app())
    for container in (_get_web_container(td), _get_api_container(td)):
        for entry in _all_branches(container.get('Environment', [])
                                   + container.get('Secrets', [])):
            if entry['Name'] == 'LOG_LEVEL':
                assert entry.get('Value') in ('INFO', 'DEBUG'), \
                    'LOG_LEVEL 高于 INFO 时这一行不输出：{}'.format(entry)


@register(_SAFE_REQ + ' / 提醒正在响时发布、提醒没有建好')
def test_review_reminder_does_not_gate_release():
    paths = []
    for pattern in ('deploy/*.sh', 'deploy/lib/*.sh', 'deploy/cfn/app.yaml',
                    'deploy/cfn/migrate.yaml', '.github/workflows/*'):
        found = glob.glob(os.path.join(REPO_ROOT, pattern))
        assert found, '没有匹配到文件：' + pattern
        paths += found
    banned = ('describe-alarms', 'rollback-configuration', 'monitoring-time',
              'AlarmReviewWaiting', 'ReviewSubmitted', _REMIND_ALARM_NAME)
    for path in paths:
        with open(path, encoding='utf-8') as fh:
            content = fh.read()
        for word in banned:
            assert word not in content, '{} 里出现了 {}'.format(
                os.path.relpath(path, REPO_ROOT), word)
    config = _get_service(_load_app()).get('DeploymentConfiguration', {})
    assert 'Alarms' not in config, 'ECS 服务不应有部署告警'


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
