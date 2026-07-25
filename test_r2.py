import urllib.request
import hmac
import hashlib
import datetime
import urllib.parse
import os

access_key = 'a96fef32046117c09009a1d3e48e0372'
secret_key = 'dcc087da81886dc6e005640255f5517b02f223fc1ca2f55060a746ec34a4543e'
account_id = '077bf6bc62b92c09ee6759220b0c8cb8'
bucket = 'run-erp-backup'
endpoint = f'https://{account_id}.r2.cloudflarestorage.com/{bucket}'

print("Testing access to R2 bucket...")
# This is a bit complex for a raw script. Let's just use restic directly locally to test it!
