#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
assert_workflow.py — GitHub Actions 工作流断言测试（deploy.yml，以及全部工作流的 uses 固定）
用法：uv run --with pyyaml==6.0.5 python deploy/tests/assert_workflow.py

注意：yaml.safe_load 把键 `on` 解析成布尔 True，访问触发器要用 wf.get(True)。
"""
import glob
import sys
import os
import re
import yaml

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WORKFLOW_DIR = os.path.join(REPO_ROOT, '.github', 'workflows')
WORKFLOW_PATH = os.path.join(WORKFLOW_DIR, 'deploy.yml')

_TESTS = []


def register(name):
    def decorator(fn):
        _TESTS.append((name, fn))
        return fn
    return decorator


def _load_deploy_wf():
    if not os.path.exists(WORKFLOW_PATH):
        raise FileNotFoundError('deploy.yml 不存在（路径：{}）'.format(WORKFLOW_PATH))
    with open(WORKFLOW_PATH, 'r', encoding='utf-8') as fh:
        return yaml.safe_load(fh)


# ---------------------------------------------------------------------------
# 触发器
# ---------------------------------------------------------------------------

@register('deploy.yml / 触发器包含 push to main 且有 paths 过滤（含 apps/web/**）')
def test_push_trigger():
    wf = _load_deploy_wf()
    # 'on' 键在 yaml.safe_load 里变成布尔 True
    triggers = wf.get(True, {})
    assert isinstance(triggers, dict), '触发器应为映射，实际：{}'.format(type(triggers))
    push = triggers.get('push', {})
    assert push, 'push 触发器不存在'
    branches = push.get('branches', [])
    assert 'main' in branches, 'push 触发器应包含 main 分支，实际：{}'.format(branches)
    paths = push.get('paths', [])
    assert paths, 'push 触发器应有 paths 过滤'
    assert 'apps/web/**' in paths, 'paths 应含 apps/web/**，实际：{}'.format(paths)
    assert 'deploy/cfn/app.yaml' in paths, 'paths 应含 deploy/cfn/app.yaml，实际：{}'.format(paths)
    assert 'deploy/release.sh' in paths, 'paths 应含 deploy/release.sh，实际：{}'.format(paths)
    has_lib = any('deploy/lib' in p for p in paths)
    assert has_lib, 'paths 应含 deploy/lib/**，实际：{}'.format(paths)
    assert 'deploy/smoke.sh' in paths, 'paths 应含 deploy/smoke.sh，实际：{}'.format(paths)
    assert 'apps/api/**' in paths, 'paths 应含 apps/api/**，实际：{}'.format(paths)
    assert 'deploy/cfn/migrate.yaml' in paths, \
        'paths 应含 deploy/cfn/migrate.yaml，实际：{}'.format(paths)


@register('deploy.yml / release 作业的干净检查覆盖 apps/web 与 apps/api')
def test_release_clean_check_covers_image_inputs():
    wf = _load_deploy_wf()
    steps = _get_jobs(wf).get('release', {}).get('steps', [])
    checks = [s['run'] for s in steps if 'git diff --quiet HEAD' in s.get('run', '')]
    assert len(checks) == 1, 'release 作业应有一个干净检查步骤，实际：{}'.format(len(checks))
    line = re.search(r'git diff --quiet HEAD -- ([^;\n]+)', checks[0])
    assert line, '干净检查应限定路径，实际：{}'.format(checks[0])
    assert line.group(1).split() == ['apps/web', 'apps/api'], \
        '干净检查路径应为 apps/web apps/api，实际：{}'.format(line.group(1))


@register('deploy.yml / 触发器包含 workflow_dispatch（输入 mode: release 或 smoke）')
def test_workflow_dispatch_trigger():
    wf = _load_deploy_wf()
    triggers = wf.get(True, {})
    wd = triggers.get('workflow_dispatch')
    assert wd is not None, 'workflow_dispatch 触发器不存在'
    inputs = wd.get('inputs', {}) if isinstance(wd, dict) else {}
    assert 'mode' in inputs, 'workflow_dispatch 应有输入 mode，实际：{}'.format(list(inputs.keys()))
    mode_input = inputs['mode']
    options = mode_input.get('options', [])
    assert 'release' in options, 'mode 输入应有 release 选项，实际：{}'.format(options)
    assert 'smoke' in options, 'mode 输入应有 smoke 选项，实际：{}'.format(options)


# ---------------------------------------------------------------------------
# 权限与并发
# ---------------------------------------------------------------------------

@register('deploy.yml / 顶层 permissions 只有 contents: read')
def test_top_level_permissions():
    wf = _load_deploy_wf()
    perms = wf.get('permissions', {})
    assert isinstance(perms, dict), '顶层 permissions 应为映射，实际：{}'.format(type(perms))
    assert set(perms.keys()) == {'contents'}, \
        '顶层 permissions 应只有 contents 键，实际：{}'.format(list(perms.keys()))
    assert perms.get('contents') == 'read', \
        '顶层 permissions.contents 应为 read，实际：{}'.format(perms.get('contents'))


@register('deploy.yml / concurrency cancel-in-progress=false')
def test_concurrency():
    wf = _load_deploy_wf()
    conc = wf.get('concurrency', {})
    assert isinstance(conc, dict), 'concurrency 应为映射，实际：{}'.format(type(conc))
    assert conc.get('cancel-in-progress') is False, \
        'concurrency.cancel-in-progress 应为 false，实际：{}'.format(conc.get('cancel-in-progress'))


# ---------------------------------------------------------------------------
# 作业
# ---------------------------------------------------------------------------

def _get_jobs(wf):
    jobs = wf.get('jobs', {})
    assert jobs, '没有 jobs 定义'
    return jobs


@register('deploy.yml / release 作业 needs check（check 先于 release）')
def test_release_needs_check():
    wf = _load_deploy_wf()
    jobs = _get_jobs(wf)
    assert 'check' in jobs, 'jobs 应有 check 作业'
    assert 'release' in jobs, 'jobs 应有 release 作业'
    release_needs = jobs['release'].get('needs', [])
    if isinstance(release_needs, str):
        release_needs = [release_needs]
    assert 'check' in release_needs, \
        'release 应 needs check，实际：{}'.format(release_needs)


@register('deploy.yml / check 和 release 只在非 smoke 模式时运行')
def test_check_and_release_not_in_smoke_mode():
    wf = _load_deploy_wf()
    jobs = _get_jobs(wf)
    for job_name in ('check', 'release'):
        job = jobs.get(job_name, {})
        condition = str(job.get('if', ''))
        assert condition, \
            '作业 {} 应有 if 条件（smoke 模式时跳过），实际无条件'.format(job_name)
        assert 'smoke' in condition, \
            '作业 {} 的 if 条件应引用 smoke，实际：{}'.format(job_name, condition)
        # 条件应包含对 mode 的不等于（!=）smoke 的判断，确保 smoke 模式时跳过
        assert ('!=' in condition or 'not' in condition.lower()), \
            '作业 {} 的 if 条件应含不等于判断（!= smoke），实际：{}'.format(job_name, condition)


@register('deploy.yml / release 作业 environment=production，permissions.id-token=write，runs-on=ubuntu-24.04-arm')
def test_release_job_config():
    wf = _load_deploy_wf()
    jobs = _get_jobs(wf)
    release = jobs.get('release', {})
    assert release.get('environment') == 'production', \
        'release.environment 应为 production，实际：{}'.format(release.get('environment'))
    perms = release.get('permissions', {})
    assert perms.get('id-token') == 'write', \
        'release.permissions.id-token 应为 write，实际：{}'.format(perms.get('id-token'))
    assert release.get('runs-on') == 'ubuntu-24.04-arm', \
        'release.runs-on 应为 ubuntu-24.04-arm，实际：{}'.format(release.get('runs-on'))


@register('deploy.yml / release 作业步骤中 deploy/release.sh 在 deploy/smoke.sh 之前')
def test_release_step_order():
    wf = _load_deploy_wf()
    jobs = _get_jobs(wf)
    release = jobs.get('release', {})
    steps = release.get('steps', [])
    release_sh_idx = None
    smoke_sh_idx = None
    for i, step in enumerate(steps):
        run_cmd = step.get('run', '')
        if 'deploy/release.sh' in run_cmd:
            release_sh_idx = i
        if 'deploy/smoke.sh' in run_cmd:
            smoke_sh_idx = i
    assert release_sh_idx is not None, 'release 作业步骤中未找到 deploy/release.sh'
    assert smoke_sh_idx is not None, 'release 作业步骤中未找到 deploy/smoke.sh'
    assert release_sh_idx < smoke_sh_idx, \
        'deploy/release.sh（步骤 {}）应在 deploy/smoke.sh（步骤 {}）之前'.format(
            release_sh_idx, smoke_sh_idx)


@register('deploy.yml / smoke 作业只在 smoke 模式时运行，没有 id-token，没有 AWS 凭证步骤')
def test_smoke_job_config():
    wf = _load_deploy_wf()
    jobs = _get_jobs(wf)
    assert 'smoke' in jobs, 'jobs 应有 smoke 作业'
    smoke = jobs['smoke']
    condition = smoke.get('if', '')
    assert condition, 'smoke 作业应有 if 条件'
    assert 'smoke' in str(condition), \
        'smoke 作业的 if 条件应引用 smoke 模式，实际：{}'.format(condition)
    perms = smoke.get('permissions', {})
    assert 'id-token' not in perms, \
        'smoke 作业不应有 id-token 权限，实际：{}'.format(perms)
    steps = smoke.get('steps', [])
    for step in steps:
        uses = step.get('uses', '')
        assert 'configure-aws-credentials' not in uses, \
            'smoke 作业步骤中不应有 configure-aws-credentials：{}'.format(uses)


@register('所有工作流 / 每个 uses 都固定到 40 位 SHA 并带版本注释')
def test_every_workflow_uses_pinned_to_sha():
    paths = sorted(glob.glob(os.path.join(WORKFLOW_DIR, '*.yml')) +
                   glob.glob(os.path.join(WORKFLOW_DIR, '*.yaml')))
    assert len(paths) >= 3, '工作流文件应至少 3 个，实际：{}'.format(paths)
    value_re = re.compile(r'^[^@\s]+@[0-9a-fA-F]{40}$')
    line_re = re.compile(r'^\s*(-\s+)?uses:')
    pinned_re = re.compile(r'uses:\s+\S+@[0-9a-fA-F]{40}\s+#\s*v\d+(\.\d+){0,2}\s*$')
    bad = []
    for path in paths:
        name = os.path.basename(path)
        with open(path, 'r', encoding='utf-8') as fh:
            content = fh.read()
        # 解析层：作业级（可复用工作流）与步骤级的全部 uses
        for job in _get_jobs(yaml.safe_load(content)).values():
            for node in [job] + job.get('steps', []):
                if 'uses' in node and not value_re.match(str(node['uses'])):
                    bad.append('{}：{}'.format(name, node['uses']))
        # 文本层：版本注释只能从原文检查
        for line in content.splitlines():
            if line_re.match(line) and not pinned_re.search(line):
                bad.append('{}：{}'.format(name, line.strip()))
    assert not bad, '未固定到 SHA 或缺版本注释：\n  ' + '\n  '.join(bad)


@register('deploy.yml / 没有 AWS_ACCESS_KEY_ID')
def test_no_aws_access_key_id():
    if not os.path.exists(WORKFLOW_PATH):
        raise FileNotFoundError('deploy.yml 不存在（路径：{}）'.format(WORKFLOW_PATH))
    with open(WORKFLOW_PATH, 'r', encoding='utf-8') as fh:
        content = fh.read()
    assert 'AWS_ACCESS_KEY_ID' not in content, \
        'deploy.yml 不应含 AWS_ACCESS_KEY_ID'


@register('所有工作流 / 跑 make check 的 PR 作业检查名 make-check 唯一且不可跳过')
def test_make_check_job_is_unique_and_unskippable():
    workflows = {}
    for path in sorted(glob.glob(os.path.join(WORKFLOW_DIR, '*.yml')) +
                       glob.glob(os.path.join(WORKFLOW_DIR, '*.yaml'))):
        with open(path, 'r', encoding='utf-8') as fh:
            workflows[os.path.basename(path)] = yaml.safe_load(fh)

    def is_make_check(step):
        return step.get('run', '').strip() == 'make check'

    ci = workflows['ci.yml']
    targets = [(job_id, job) for job_id, job in _get_jobs(ci).items()
               if any(is_make_check(s) for s in job.get('steps', []))]
    assert len(targets) == 1, \
        'ci.yml 应恰有一个跑 make check 的作业，实际：{}'.format([j for j, _ in targets])
    job_id, job = targets[0]

    # 必过检查只按名字匹配，重名的作业（哪怕被跳过）也能让它变绿
    check_name = job.get('name', job_id)
    same = ['{}:{}'.format(file, other_id)
            for file, wf in workflows.items()
            for other_id, other in _get_jobs(wf).items()
            if other.get('name', other_id) == check_name]
    assert len(same) == 1, '检查名 {} 应唯一，实际：{}'.format(check_name, same)

    assert job_id == 'make-check', '作业 id 应为 make-check，实际：{}'.format(job_id)
    # 跳过的必过检查算通过
    extra = [k for k in ('name', 'if', 'needs', 'strategy', 'continue-on-error') if k in job]
    assert not extra, '作业 make-check 不应含：{}'.format(extra)
    for step in filter(is_make_check, job['steps']):
        extra = [k for k in ('if', 'continue-on-error') if k in step]
        assert not extra, 'make check 步骤不应含：{}'.format(extra)

    triggers = ci.get(True)
    assert isinstance(triggers, dict) and 'pull_request' in triggers, \
        'ci.yml 应由 pull_request 触发，实际：{}'.format(triggers)
    assert triggers['pull_request'] is None, \
        'ci.yml 的 pull_request 不应有过滤，实际：{}'.format(triggers['pull_request'])


@register('ci.yml 与 deploy.yml / 顶层 env 设 UV_MANAGED_PYTHON=1')
def test_workflows_use_uv_managed_python():
    # 不让 PR 检查用 runner 自带的系统 Python（可能比发布与站点用的旧）
    for name in ('ci.yml', 'deploy.yml'):
        with open(os.path.join(WORKFLOW_DIR, name), 'r', encoding='utf-8') as fh:
            env = yaml.safe_load(fh).get('env', {})
        assert env.get('UV_MANAGED_PYTHON') == '1', \
            '{} 顶层 env.UV_MANAGED_PYTHON 应为 "1"，实际：{!r}'.format(
                name, env.get('UV_MANAGED_PYTHON'))


@register('所有工作流 / 每个作业都有正整数的 timeout-minutes')
def test_every_job_has_timeout():
    paths = sorted(glob.glob(os.path.join(WORKFLOW_DIR, '*.yml')) +
                   glob.glob(os.path.join(WORKFLOW_DIR, '*.yaml')))
    assert len(paths) >= 3, '工作流文件应至少 3 个，实际：{}'.format(paths)
    bad = []
    for path in paths:
        with open(path, 'r', encoding='utf-8') as fh:
            jobs = _get_jobs(yaml.safe_load(fh))
        for job_id, job in jobs.items():
            value = job.get('timeout-minutes')
            # bool 是 int 的子类，要单独排除
            if type(value) is not int or value <= 0:
                bad.append('{}:{}={!r}'.format(os.path.basename(path), job_id, value))
    assert not bad, '缺少正整数 timeout-minutes：{}'.format(bad)


@register('ci.yml make-check 与 deploy.yml check / runs-on 相同且不以 -latest 结尾')
def test_make_check_jobs_share_fixed_runner():
    runners = []
    for name, job_id in (('ci.yml', 'make-check'), ('deploy.yml', 'check')):
        with open(os.path.join(WORKFLOW_DIR, name), 'r', encoding='utf-8') as fh:
            runners.append(_get_jobs(yaml.safe_load(fh))[job_id].get('runs-on'))
    assert all(isinstance(r, str) for r in runners), \
        '两个 make check 作业的 runs-on 应为字符串，实际：{}'.format(runners)
    assert runners[0] == runners[1], '两个 make check 作业的 runs-on 应相同，实际：{}'.format(runners)
    assert not str(runners[0]).endswith('-latest'), \
        'runs-on 不应以 -latest 结尾，实际：{}'.format(runners[0])


# ---------------------------------------------------------------------------
# 镜像构建
# ---------------------------------------------------------------------------

@register('（支撑）基础镜像取自 Docker Hub')
def test_base_images_from_docker_hub():
    for app, image in (('web', 'node:26-slim'), ('api', 'python:3.14-slim')):
        path = os.path.join(REPO_ROOT, 'apps', app, 'Dockerfile')
        with open(path, 'r', encoding='utf-8') as fh:
            froms = re.findall(r'^FROM\s+(\S+)(?:\s+AS\s+(\S+))?', fh.read(), re.MULTILINE)
        # FROM 前一个阶段名（如 FROM deps）不拉镜像，不算
        stages = {stage for _, stage in froms}
        images = [ref for ref, _ in froms if ref not in stages]
        assert images == [image, image], \
            'apps/{}/Dockerfile 的两个 FROM 应为 {}，实际：{}'.format(app, image, images)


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
