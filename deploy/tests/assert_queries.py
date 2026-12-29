#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
assert_queries.py — 用真的 jmespath 执行部署脚本里的 --query
用法：uv run --with jmespath==1.1.0 python deploy/tests/assert_queries.py

假 aws 就是本文件（--fake-aws 模式）：按线上 API 的 JSON 结构造响应，执行脚本传来的 --query，
按 AWS CLI 的 text 格式输出。没有建模的调用以 99 退出。不访问真实 AWS，回源密钥是假值。
"""
import json
import os
import shlex
import subprocess
import sys
import tempfile

import jmespath

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
STATES = ('now', 'after-step7', 'after-step9')
SECRET = 'FAKE-ORIGIN-SECRET'

ARN = 'arn:aws:elasticloadbalancing:ap-southeast-1:111111111111:'
ALB_ARN = ARN + 'loadbalancer/app/mysecretary-alb/abc123'
LISTENER_ARN = ARN + 'listener/app/mysecretary-alb/abc123/https443'
HTTP_ARN = ARN + 'listener/app/mysecretary-alb/abc123/http80'
SEC_TG = ARN + 'targetgroup/mysecretary-tg/111'
RULE = ARN + 'listener-rule/app/mysecretary-alb/abc123/https443/r'
TOPIC = 'arn:aws:sns:ap-southeast-1:111111111111:mysecretary-alerts'

ECS = 'arn:aws:ecs:ap-southeast-1:111111111111:'
ECR = '111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/'
WEB_TD = ECS + 'task-definition/curryxu-blog-web:1'
MIGRATE_TD = ECS + 'task-definition/curryxu-blog-migrate:1'
MIGRATE_TASK = ECS + 'task/mysecretary/fake-task-id'

# release.sh 从 base 栈读的输出
BASE_OUTPUTS = {
    'ClusterName': 'mysecretary',
    'AlbSubnetIds': 'subnet-aaa,subnet-bbb',
    'WebRepositoryUri': ECR + 'curryxu-blog-web',
    'ExecutionRoleArn': 'arn:aws:iam::111111111111:role/fake-execution',
    'WebTaskSecurityGroupId': 'sg-0task',
    'ApiRepositoryUri': ECR + 'curryxu-blog-api',
    'ApiLogGroupName': '/ecs/curryxu-blog/api',
    'DbHost': 'db.example.com',
    'DbSecretArn': 'arn:fake-blog-db',
    'MediaBucketName': 'fake-media-bucket',
    'TaskRoleArn': 'arn:aws:iam::111111111111:role/fake-task',
}

# 迁移任务的几种结局（FAKE_MIGRATION） -> release.sh 应以什么退出、输出里应有什么
MIGRATIONS = {
    'ok': (0, '迁移成功'),
    'exit-1': (1, '退出码 1'),
    'no-exit-code': (1, 'CannotPullContainerError: fake'),
    'failures': (1, 'RESOURCE:MEMORY'),
}


def migration_response(op, outcome):
    """按 ECS API 的结构造 run-task / describe-tasks 的响应。"""
    if op == 'run-task':
        if outcome == 'failures':
            return {'tasks': [], 'failures': [{'arn': 'fake', 'reason': 'RESOURCE:MEMORY'}]}
        return {'tasks': [{'taskArn': MIGRATE_TASK}], 'failures': []}
    container = {'name': 'migrate', 'lastStatus': 'STOPPED'}
    reason = 'Essential container in task exited'
    if outcome == 'no-exit-code':
        reason = 'CannotPullContainerError: fake'
    else:
        container['exitCode'] = 1 if outcome == 'exit-1' else 0
    return {'tasks': [{'containers': [container], 'stoppedReason': reason}], 'failures': []}


# deploy 收到的参数里，来自共用栈与共用 ALB 的那几个
EXPECTED_PARAMS = {
    'AlbListenerArn': LISTENER_ARN,
    'AlbSecurityGroupId': 'sg-0alb',
    'ClusterName': 'mysecretary',
    'AlertTopicArn': TOPIC,
    'AlbSubnetIds': 'subnet-aaa,subnet-bbb',
    'AlbFullName': 'app/mysecretary-alb/abc123',
    'VpcId': 'vpc-0abc',
    'AlbDnsName': 'alb.example.com',
    'AlbCanonicalHostedZoneId': 'ZALB',
    'HostedZoneId': 'ZONE123',
    'AuthorParameterExists': 'true',
}

# status.sh 的监听器快照行
EXPECTED_SUMMARY = {
    'now': 'default=forward:%s certs=2 rules=4' % SEC_TG,
    'after-step7': 'default=fixed-response:404 certs=2 rules=5',
    'after-step9': 'default=fixed-response:404 certs=2 rules=5',
}
NEW_SECRET = 'FAKE-ROTATED-SECRET'

# 部署中途被别人改动的东西（FAKE_CHANGE） -> infra.sh 失败时应说到的内容
CHANGES = {
    'condition': '默认动作或已有规则',
    'action': '默认动作或已有规则',
    'default': '默认动作或已有规则',
    'transforms': '默认动作或已有规则',
    'certificate': '证书',
}


# ---------------------------------------------------------------- 线上结构样例

def stack(status, outputs=(), parameters=()):
    return {'Stacks': [{
        'StackStatus': status,
        'Outputs': [{'OutputKey': k, 'OutputValue': v} for k, v in outputs],
        'Parameters': [{'ParameterKey': k, 'ParameterValue': v} for k, v in parameters],
    }]}


def stacks(state):
    outputs = [('HttpsListenerArn', LISTENER_ARN), ('AlbSecurityGroupId', 'sg-0alb'),
               ('ClusterName', 'mysecretary'), ('AlertTopicArn', TOPIC),
               ('DbEndpoint', 'db.example.com'), ('BlogDbSecretArn', 'arn:fake-blog-db'), ('DbSecurityGroupId', 'sg-0db')]
    if state != 'after-step9':
        outputs.append(('TargetGroupArn', SEC_TG))
    return {
        'mysecretary-base': stack(
            'IMPORT_COMPLETE' if state == 'after-step9' else 'UPDATE_COMPLETE', outputs),
        'curryxu-blog-base': stack(
            'UPDATE_COMPLETE', [('ListenerRuleArn', RULE + '100')] + list(BASE_OUTPUTS.items()),
            [('ListenerRulePriority', '100')]),
        'curryxu-blog-app': stack('UPDATE_COMPLETE', [('WebTaskDefinitionArn', WEB_TD)],
                                  [('WebImageTag', 'abc12345')]),
        'curryxu-blog-migrate': stack('UPDATE_COMPLETE', [('TaskDefinitionArn', MIGRATE_TD)]),
    }


def forward(tg):
    return [{'Type': 'forward', 'TargetGroupArn': tg, 'Order': 1,
             'ForwardConfig': {'TargetGroups': [{'TargetGroupArn': tg, 'Weight': 1}]}}]


def listeners(state):
    default = forward(SEC_TG) if state == 'now' else [{
        'Type': 'fixed-response',
        'FixedResponseConfig': {'StatusCode': '404', 'ContentType': 'text/plain'}}]
    return [
        {'ListenerArn': LISTENER_ARN, 'LoadBalancerArn': ALB_ARN, 'Port': 443,
         'Protocol': 'HTTPS', 'DefaultActions': default},
        {'ListenerArn': HTTP_ARN, 'LoadBalancerArn': ALB_ARN, 'Port': 80, 'Protocol': 'HTTP',
         'DefaultActions': [{'Type': 'redirect', 'RedirectConfig': {
             'Protocol': 'HTTPS', 'Port': '443', 'StatusCode': 'HTTP_301'}}]},
    ]


def host(name):
    return {'Field': 'host-header', 'Values': [name], 'HostHeaderConfig': {'Values': [name]}}


def rules(state, change=None):
    def rule(priority, conditions, actions):
        return {'RuleArn': RULE + priority, 'Priority': priority, 'Conditions': conditions,
                'Actions': actions, 'IsDefault': priority == 'default'}

    origin = {'Field': 'http-header', 'HttpHeaderConfig': {
        'HttpHeaderName': 'X-Origin-Verify',
        'Values': [NEW_SECRET if change == 'condition' else SECRET]}}
    out = [
        rule('100', [host('blog.curryxu.com')], forward(ARN + 'targetgroup/blog/222')),
        rule('110', [host('api.curryxu.com'), origin], forward(SEC_TG)),
        rule('111', [host('api.curryxu.com')], forward(SEC_TG)),
    ]
    if change == 'action':
        out[1]['Actions'] = forward(ARN + 'targetgroup/other/333')
    if change == 'transforms':
        out[1]['Transforms'] = [{'Type': 'host-header-rewrite', 'HostHeaderRewriteConfig': {
            'Rewrites': [{'Regex': '.*', 'Replace': 'other.example.com'}]}}]
    if state != 'now':
        out.append(rule('120', [host('secretary.curryxu.com')], forward(SEC_TG)))
    out.append(rule('default', [], listeners(state)[0]['DefaultActions']))
    return {'Rules': out}


# ---------------------------------------------------------------- 假 aws

def unmodeled(args):
    sys.stderr.write('[assert_queries 假 aws] 没有建模的调用：%s\n' % ' '.join(args[:2]))
    sys.exit(99)


def text(value):
    def cell(v):
        return 'None' if v is None else str(v)

    if isinstance(value, list):
        if value and isinstance(value[0], list):
            return '\n'.join('\t'.join(cell(v) for v in row) for row in value)
        return '\t'.join(cell(v) for v in value)
    return cell(value)


def fake_aws(args):
    state = os.environ['FAKE_STATE']
    if args == ['--version']:
        print('aws-cli/2.17.0 Python/3.11.0')
        return

    def opt(*names):
        for name in names:
            if name in args:
                return args[args.index(name) + 1]
        return None

    op = tuple(args[:2])
    # 改动在部署之后才看得到
    change = os.environ.get('FAKE_CHANGE') if os.path.exists(os.environ['FAKE_DEPLOY_LOG']) else None
    if op == ('cloudformation', 'deploy'):
        with open(os.environ['FAKE_DEPLOY_LOG'], 'w') as f:
            json.dump(args[args.index('--parameter-overrides') + 1:], f)
        with open(os.environ['FAKE_DEPLOY_LOG'] + '.stacks', 'a') as f:
            f.write(opt('--stack-name') + '\n')
        return
    if op == ('ecs', 'wait'):
        return

    if op == ('sts', 'get-caller-identity'):
        data = {'Account': '111111111111'}
    elif op == ('cloudformation', 'describe-stacks'):
        name = opt('--stack-name')
        if name not in stacks(state):
            sys.stderr.write('An error occurred (ValidationError) when calling the DescribeStacks '
                             'operation: Stack with id %s does not exist\n' % name)
            sys.exit(254)
        data = stacks(state)[name]
    elif op == ('elbv2', 'describe-listeners'):
        # --listener-arn 是 CLI 接受的 --listener-arns 缩写
        arn = opt('--listener-arns', '--listener-arn')
        found = [x for x in listeners(state)
                 if (x['ListenerArn'] == arn if arn else
                     x['LoadBalancerArn'] == opt('--load-balancer-arn'))]
        if not found:
            unmodeled(args)
        data = {'Listeners': found}
        # 只改监听器本身的默认动作，规则列表里的 default 行保持原样
        if change == 'default' and arn == LISTENER_ARN:
            data = {'Listeners': [dict(found[0], DefaultActions=[{
                'Type': 'fixed-response', 'FixedResponseConfig': {'StatusCode': '503'}}])]}
    elif op == ('elbv2', 'describe-rules') and opt('--listener-arn') == LISTENER_ARN:
        data = rules(state, change)
    elif op == ('elbv2', 'describe-listener-certificates'):
        other = 'cert-x' if change == 'certificate' else 'cert-b'
        data = {'Certificates': [{'CertificateArn': 'cert-a', 'IsDefault': True},
                                 {'CertificateArn': other, 'IsDefault': False}]}
    elif op == ('elbv2', 'describe-load-balancers') and opt('--load-balancer-arns') == ALB_ARN:
        data = {'LoadBalancers': [{
            'LoadBalancerArn': ALB_ARN, 'LoadBalancerName': 'mysecretary-alb',
            'DNSName': 'alb.example.com', 'CanonicalHostedZoneId': 'ZALB', 'VpcId': 'vpc-0abc',
            'AvailabilityZones': [{'ZoneName': 'ap-southeast-1b', 'SubnetId': 'subnet-bbb'},
                                  {'ZoneName': 'ap-southeast-1a', 'SubnetId': 'subnet-aaa'}]}]}
    elif op == ('route53', 'list-hosted-zones-by-name'):
        data = {'HostedZones': [{'Id': '/hostedzone/ZONE123', 'Name': 'curryxu.com.'}]}
    elif op == ('ce', 'list-cost-allocation-tags'):
        data = {'CostAllocationTags': [{'TagKey': 'Project', 'Status': 'Active'}]}
    elif op == ('ecs', 'describe-services'):
        data = {'services': [{'runningCount': 1, 'desiredCount': 1, 'deployments': [
            {'status': 'PRIMARY', 'rolloutState': 'COMPLETED', 'taskDefinition': WEB_TD}]}]}
    elif op in (('ecs', 'run-task'), ('ecs', 'describe-tasks')):
        data = migration_response(args[1], os.environ['FAKE_MIGRATION'])
    elif op == ('ssm', 'get-parameter'):
        data = {'Parameter': {'Name': '/curryxu-blog/author-account-id'}}
    elif op == ('ecr', 'describe-images'):
        return  # 两个镜像都已在仓库里
    else:
        unmodeled(args)
    query = opt('--query')
    if query is None or opt('--output') != 'text':
        unmodeled(args)
    print(text(jmespath.search(query, data)))


# ---------------------------------------------------------------- 用例

def write_exe(path, body):
    with open(path, 'w') as f:
        f.write('#!/bin/sh\n' + body + '\n')
    os.chmod(path, 0o755)


def run_script(tmp, state, script, change=None, migration='ok'):
    env = {
        # 假命令目录排在最前；凭证与配置指向空处，任何情况下都碰不到真实账号
        'PATH': tmp + os.pathsep + os.environ['PATH'],
        'HOME': tmp,
        'AWS_CONFIG_FILE': os.devnull,
        'AWS_SHARED_CREDENTIALS_FILE': os.devnull,
        'DEPLOY_ENV_FILE': os.path.join(tmp, 'deploy.local.env'),
        'FAKE_STATE': state,
        'FAKE_DEPLOY_LOG': os.path.join(tmp, 'deploy.json'),
        'POLL_INTERVAL': '0',
        'FAKE_CHANGE': change or '',
        'FAKE_MIGRATION': migration,
    }
    proc = subprocess.run(['bash', os.path.join(REPO_ROOT, 'deploy', script)], env=env,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
    return proc.returncode, proc.stdout.decode('utf-8', 'replace')


def check(state, script, change=None):
    """返回失败原因列表。change 见 CHANGES：部署中途有东西被改，infra.sh 必须失败。"""
    with tempfile.TemporaryDirectory() as tmp:
        write_exe(os.path.join(tmp, 'aws'), 'exec %s %s --fake-aws "$@"' % (
            shlex.quote(sys.executable), shlex.quote(os.path.abspath(__file__))))
        write_exe(os.path.join(tmp, 'curl'), "printf '200'")
        with open(os.path.join(tmp, 'deploy.local.env'), 'w') as f:
            f.write('BUDGET_EMAIL=test@example.com\n')

        rc, out = run_script(tmp, state, script, change)
        shown = out.replace(SECRET, '<密钥>').replace(NEW_SECRET, '<新密钥>')
        problems = []
        if change:
            if rc == 0 or 'aws elbv2 delete-rule' not in out or CHANGES[change] not in out:
                problems.append('应失败并给出回退办法，退出码 %d，输出：\n%s' % (rc, shown))
        elif rc != 0:
            problems.append('退出码 %d，输出：\n%s' % (rc, shown))
        if SECRET in out or NEW_SECRET in out:
            problems.append('输出含回源密钥')
        if script == 'status.sh' and EXPECTED_SUMMARY[state] not in out:
            problems.append('输出没有 %r，实际：\n%s' % (EXPECTED_SUMMARY[state], shown))
        if script == 'infra.sh':
            log = os.path.join(tmp, 'deploy.json')
            if not os.path.exists(log):
                problems.append('没有调用 cloudformation deploy')
            else:
                with open(log) as f:
                    params = dict(p.split('=', 1) for p in json.load(f))
                for key, want in EXPECTED_PARAMS.items():
                    if params.get(key) != want:
                        problems.append('%s=%r，期望 %r' % (key, params.get(key), want))
        return problems


def check_release(outcome):
    """release.sh 的 --query 对着 ECS / CloudFormation 的真实响应结构执行。"""
    want_rc, want_text = MIGRATIONS[outcome]
    with tempfile.TemporaryDirectory() as tmp:
        write_exe(os.path.join(tmp, 'aws'), 'exec %s %s --fake-aws "$@"' % (
            shlex.quote(sys.executable), shlex.quote(os.path.abspath(__file__))))
        write_exe(os.path.join(tmp, 'docker'), 'exit 0')
        with open(os.path.join(tmp, 'deploy.local.env'), 'w') as f:
            f.write('BUDGET_EMAIL=test@example.com\n')

        rc, out = run_script(tmp, 'now', 'release.sh', migration=outcome)
        problems = []
        if rc != want_rc or want_text not in out:
            problems.append('期望退出码 %d 且输出含 %r，实际退出码 %d，输出：\n%s'
                            % (want_rc, want_text, rc, out))
        stacks_log = os.path.join(tmp, 'deploy.json.stacks')
        deployed = []
        if os.path.exists(stacks_log):
            with open(stacks_log) as f:
                deployed = f.read().split()
        want_stacks = ['curryxu-blog-migrate'] + (['curryxu-blog-app'] if want_rc == 0 else [])
        if deployed != want_stacks:
            problems.append('部署的栈是 %r，期望 %r' % (deployed, want_stacks))
        if want_rc == 0:
            # base 栈没有 AuthorParameterArn 输出：查询得到 None，传给应用栈的必须是空串
            with open(os.path.join(tmp, 'deploy.json')) as f:
                params = dict(p.split('=', 1) for p in json.load(f))
            if params.get('AuthorParameterArn') != '':
                problems.append('AuthorParameterArn=%r，期望空串' % params.get('AuthorParameterArn'))
        return problems


def main():
    failed = 0
    for outcome in MIGRATIONS:
        name = '数据库迁移先于应用发布 / 查询对得上 ECS 的响应结构（%s）' % outcome
        problems = check_release(outcome)
        if problems:
            failed += 1
            print('失败 %s：%s' % (name, '；'.join(problems)))
        else:
            print('通过 %s' % name)
    for state in STATES:
        cases = [('infra.sh', None)] + [('infra.sh', c) for c in CHANGES] + [('status.sh', None)]
        for script, change in cases:
            if change:
                scenario = '已有配置被改动时部署失败且不泄露条件值'
            elif state == 'now':
                scenario = '接入后监听器的默认转发与已有配置不变'
            else:
                scenario = '默认动作不指向任何站点时也能部署'
            name = '接入共用负载均衡不影响「我的秘书」/ %s（%s / %s%s）' % (
                scenario, state, script, ' / 改了 %s' % change if change else '')
            problems = check(state, script, change)
            if problems:
                failed += 1
                print('失败 %s：%s' % (name, '；'.join(problems)))
            else:
                print('通过 %s' % name)
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    if sys.argv[1:2] == ['--fake-aws']:
        fake_aws(sys.argv[2:])
    else:
        main()
