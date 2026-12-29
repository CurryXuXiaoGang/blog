# Sourced (not run) by every script that starts the app on a developer's machine: the developer's
# own AWS login, which may be an administrator's, must never reach it (design D26).
unset AWS_PROFILE AWS_DEFAULT_PROFILE AWS_SESSION_TOKEN AWS_SECURITY_TOKEN
# the second would switch AWS_ENDPOINT_URL_S3 below off
unset AWS_ENDPOINT_URL AWS_IGNORE_CONFIGURED_ENDPOINT_URLS
export AWS_ACCESS_KEY_ID=local
export AWS_SECRET_ACCESS_KEY=local
export AWS_CONFIG_FILE=/nonexistent/aws-config
export AWS_SHARED_CREDENTIALS_FILE=/nonexistent/aws-credentials
export AWS_EC2_METADATA_DISABLED=true
# a client built without an endpoint would otherwise go to real AWS; S3_ENDPOINT_URL still wins
export AWS_ENDPOINT_URL_S3=http://s3.invalid
