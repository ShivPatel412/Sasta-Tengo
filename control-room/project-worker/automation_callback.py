"""Opt-in callback client. No secrets in URLs, no redirects or retries."""
import json
import urllib.request
from urllib.error import HTTPError

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None

class Callback:
    def __init__(self, origin, key, send=None):
        if origin != 'https://studio.shivpatel.in' or not isinstance(key,str) or len(key)<32:
            raise ValueError('Invalid callback configuration')
        self.url=origin+'/api/jobs/automation-events'
        self.key=key
        self.send=send or self._send
    def _send(self, payload):
        req=urllib.request.Request(self.url,data=json.dumps(payload).encode(),headers={'Authorization':'Bearer '+self.key,'Content-Type':'application/json'},method='POST')
        with urllib.request.build_opener(NoRedirect).open(req,timeout=10) as response:
            body=response.read(16385)
            if len(body)>16384: raise ValueError('Callback response too large')
            return json.loads(body)
    def begin(self, workflow_id, name, integration, operation, identity):
        row=self.send(dict(action='begin',workflow_id=workflow_id,workflow_name=name,integration=integration,operation=operation,idempotency_key=identity))
        if row.get('duplicate'): raise ValueError('Duplicate callback identity')
        return {'id':str(row['id']),'version':int(row['version'])}
    def event(self, tracking, status, error_code=None):
        payload=dict(tracking,status=status)
        if error_code: payload['error_code']=error_code
        result=self.send(payload)
        if result.get('ok') is not True or result.get('version')!=tracking['version']+1:
            raise ValueError('Invalid callback acknowledgement')
        return {'id':tracking['id'],'version':result['version']}
