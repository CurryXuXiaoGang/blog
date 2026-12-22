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
