"""Applies to every test, before anything imports boto3 (design D26).

The environment is overwritten, not defaulted: the developer's own AWS login, which may be an
administrator's, must not reach a test run.
"""

from __future__ import annotations

import os

for _name in (
    "AWS_PROFILE",
    "AWS_DEFAULT_PROFILE",
    "AWS_SESSION_TOKEN",
    "AWS_SECURITY_TOKEN",
    "AWS_ENDPOINT_URL",
    "AWS_IGNORE_CONFIGURED_ENDPOINT_URLS",  # would switch the endpoint below off
    "MEDIA_BUCKET",
    "S3_ENDPOINT_URL",
):
    os.environ.pop(_name, None)

os.environ.update(
    {
        "AWS_ACCESS_KEY_ID": "local",
        "AWS_SECRET_ACCESS_KEY": "local",
        "AWS_CONFIG_FILE": "/nonexistent/aws-config",
        "AWS_SHARED_CREDENTIALS_FILE": "/nonexistent/aws-credentials",
        "AWS_EC2_METADATA_DISABLED": "true",
        # a client built without an endpoint would otherwise go to real AWS
        "AWS_ENDPOINT_URL_S3": "http://s3.invalid",
        # nor may asking who the caller is; a test standing in for STS removes this inside mock_aws
        "AWS_ENDPOINT_URL_STS": "http://sts.invalid",
        # lets moto recognise the unresolvable test endpoint; read when moto is first imported
        "MOTO_S3_CUSTOM_ENDPOINTS": "http://s3.invalid",
    }
)
