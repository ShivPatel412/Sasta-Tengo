#!/usr/bin/env python3
"""List old completed backup sets only. Never remove or modify files."""
import argparse,datetime,json,pathlib
parser=argparse.ArgumentParser()
parser.add_argument('root',type=pathlib.Path)
parser.add_argument('--days',type=int,default=30)
parser.add_argument('--keep',type=int,default=7)
args=parser.parse_args()
if not 7<=args.days<=3650 or not 2<=args.keep<=1000:parser.error('Keep at least 7 days and 2 sets')
root=args.root.resolve(strict=True)
approved=pathlib.Path('/mnt/e/ServerBackups/Databases/Sasta-Tengo')
if not root.is_relative_to(approved):parser.error('Unapproved backup root')
sets=[]
for path in root.iterdir():
 if path.is_symlink() or not path.is_dir() or (path/'manifest.json').is_symlink() or not (path/'manifest.json').is_file():continue
 try:
  data=json.loads((path/'manifest.json').read_text())
  date=datetime.datetime.fromisoformat(data['created_utc'])
  if data['format']=='STP4GCM1' and date.tzinfo:sets.append((date,path.name))
 except (ValueError,KeyError,OSError):continue
sets.sort(reverse=True)
cutoff=datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(days=args.days)
print(json.dumps({'mode':'plan_only','deletion_executed':False,'requires_verified_restore_and_separate_approval':True,'candidates':[name for i,(date,name) in enumerate(sets) if i>=args.keep and date<cutoff]},indent=2))
