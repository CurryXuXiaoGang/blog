# Sourced (not run) by every script that starts the app on a developer's machine: the developer's
# own AWS login, which may be an administrator's, must never reach it (design D26).
unset AWS_PROFILE AWS_DEFAULT_PROFILE AWS_SESSION_TOKEN AWS_SECURITY_TOKEN
export AWS_ACCESS_KEY_ID=local
export AWS_SECRET_ACCESS_KEY=local
export AWS_CONFIG_FILE=/nonexistent/aws-config
export AWS_SHARED_CREDENTIALS_FILE=/nonexistent/aws-credentials
export AWS_EC2_METADATA_DISABLED=true
