const SHA=/^[a-f0-9]{64}$/;
export function privateReels(job){
  return (Array.isArray(job?.private_reels)?job.private_reels:[]).filter(r=>SHA.test(r?.asset_sha256)&&
    r.approved===false&&r.published===false&&r.duration_ms>=45000&&r.duration_ms<=60000&&
    r.width===1080&&r.height===1920&&r.fps===60).map(r=>{
    const base='/api/admin/gaming-private-reels/'+job.id+'/'+r.asset_sha256;
    return {id:r.asset_sha256,title:String(r.title||'Private reel').slice(0,160),
      job_id:job.id,clipNumber:1,sourceExecution:job.execution_id,duration_seconds:r.duration_ms/1000,
      width:r.width,height:r.height,fps:r.fps,caption_mode:r.caption_mode,
      qa_status:r.qa_status,render_status:'PRIVATE_RENDERED',approved:false,published:false,
      preview:base+'/video.mp4',download:base+'/video.mp4?download=1',cover:base+'/instagram.jpg'};
  });
}
