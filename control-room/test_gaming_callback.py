"""Synthetic adapter tests; stub production imports, never run the actual pipeline."""
import importlib.util
import pathlib
import sys
import types
import unittest
from unittest.mock import patch

def load():
    master=types.ModuleType("v7_master")
    master.resume=lambda *a,**k: (_ for _ in ()).throw(AssertionError("Real pipeline forbidden"))
    prod=types.ModuleType("v7_production")
    prod.HOME=prod.ROOT=pathlib.Path("/synthetic-disabled")
    prod.read=prod.trusted=prod.write=lambda *a,**k: None
    spec=importlib.util.spec_from_file_location("gaming_callback_fixture",pathlib.Path(__file__).with_name("gaming_v71_worker.py"))
    module=importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules,{"v7_master":master,"v7_production":prod}):
        spec.loader.exec_module(module)
    return module

class CallbackTests(unittest.TestCase):
    def test_states(self):
        m=load()
        for state,expected in [("HOLD","uncertain"),("CHECKPOINTED","uncertain"),("FAILED","failed"),("CANCELLED","cancelled")]:
            events=[]
            def send(payload):
                events.append(payload)
                return {"id":1,"version":1,"duplicate":False} if payload.get("action")=="begin" else {"ok":True,"version":payload["version"]+1}
            cb=m.GamingCallback("x"*32,send)
            tracking=cb.start({"id":"synthetic"})
            cb.finish(tracking,state)
            self.assertEqual(events[-1]["status"],expected)
            self.assertEqual(events[-1]["version"],2)
    def test_disabled_and_bad_key(self):
        m=load()
        with patch.dict(m.os.environ,{},clear=True): self.assertIsNone(m.configured_callback())
        with self.assertRaises(ValueError): m.GamingCallback("short")
    def test_invalid_ack(self):
        m=load()
        cb=m.GamingCallback("x"*32,lambda p:{"ok":True,"version":99})
        with self.assertRaises(ValueError):cb.event({"id":"1","version":1},"running")
if __name__=="__main__":unittest.main()
