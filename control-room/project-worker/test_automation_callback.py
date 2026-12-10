import unittest
from automation_callback import Callback
class CallbackTests(unittest.TestCase):
    def test_lifecycle(self):
        events=[]
        def send(payload):
            events.append(payload)
            return {'id':1,'version':1,'duplicate':False} if payload.get('action')=='begin' else {'ok':True,'version':payload['version']+1}
        c=Callback('https://studio.shivpatel.in','x'*32,send)
        t=c.begin('fixture','Fixture','github','workflow','synthetic')
        t=c.event(t,'running')
        c.event(t,'succeeded')
        self.assertEqual([e.get('status') for e in events],[None,'running','succeeded'])
        self.assertEqual(events[-1]['version'],2)
    def test_invalid_destination(self):
        with self.assertRaises(ValueError):Callback('https://example.invalid','x'*32)
    def test_duplicate(self):
        c=Callback('https://studio.shivpatel.in','x'*32,lambda p:{'duplicate':True})
        with self.assertRaises(ValueError):c.begin('fixture','Fixture','github','workflow','synthetic')
if __name__=='__main__':unittest.main()
