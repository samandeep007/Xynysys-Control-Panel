import React,{useEffect,useState}from'react';
import{useDropzone}from'react-dropzone';
import api from'../services/api';
import{ChevronRight,File,Folder,FolderPlus,Image,MoreHorizontal,Pencil,Trash2,UploadCloud,X}from'lucide-react';
import{useAuth}from'../context/AuthContext';

const size=n=>n?`${(n/1024/1024).toFixed(n>1048576?1:2)} MB`:'';

export default function ProjectDrive({projectId}){
  const{user}=useAuth(),[folder,setFolder]=useState('/'),[items,setItems]=useState([]),[modal,setModal]=useState(false),[edit,setEdit]=useState(null),[busy,setBusy]=useState(false),[permissions,setPermissions]=useState({});
  const load=()=>api.get(`/files/projects/${projectId}`,{params:{folder}}).then(r=>{setItems(r.data.items||[]);setPermissions(r.data.permissions||{})});
  useEffect(()=>{load()},[folder]);

  async function upload(files){
    if(!files.length)return;setBusy(true);
    try{const fd=new FormData();fd.append('folder',folder);files.forEach(f=>fd.append('files',f));await api.post(`/files/projects/${projectId}/upload`,fd);await load()}
    finally{setBusy(false)}
  }
  const dz=useDropzone({onDrop:upload,multiple:true,disabled:user.role==='Auditor'});
  const parts=folder==='/'?[]:folder.split('/').filter(Boolean);
  function open(i){if(i.kind==='folder')setFolder(folder==='/'?`/${i.name}`:`${folder}/${i.name}`);else window.open(i.url,'_blank','noopener,noreferrer')}
  function canEdit(i){return permissions.canManageAll||String(i.uploadedBy?._id||i.uploadedBy)===String(user._id)}

  async function remove(item){
    if(!window.confirm(`Delete ${item.name}${item.kind==='folder'?' and everything inside it':''}?`))return;
    await api.delete(`/files/${item._id}`);await load();
  }

  return <section className="project-drive">
    <div className="drive-side"><span className="section-label">PROJECT DIRECTORY</span><h3>Shared files</h3><p>Managers control the project directory. Everyone else controls only what they upload.</p><button onClick={()=>setFolder('/')}>All files</button>{user.role!=='Auditor'&&<button onClick={()=>setModal(true)}><FolderPlus/>New folder</button>}</div>
    <div className="drive-main">
      {user.role!=='Auditor'&&<div {...dz.getRootProps()} className={`drive-drop ${dz.isDragActive?'active':''}`}><input {...dz.getInputProps()}/><UploadCloud/><b>{busy?'Uploading…':'Drop project files here'}</b><span>or click to browse · 50 MB per file</span></div>}
      <div className="drive-toolbar"><div className="drive-crumbs"><button onClick={()=>setFolder('/')}>Drive</button>{parts.map((x,i)=><React.Fragment key={i}><ChevronRight/><button onClick={()=>setFolder('/'+parts.slice(0,i+1).join('/'))}>{x}</button></React.Fragment>)}</div>{user.role!=='Auditor'&&<button onClick={()=>setModal(true)}><FolderPlus/>Folder</button>}</div>
      <div className="drive-grid">{items.map(i=>{const Icon=i.kind==='folder'?Folder:i.mimeType?.startsWith('image/')?Image:File;return <article key={i._id} className="drive-item-wrap"><button className="drive-item" onClick={()=>open(i)}><span><Icon/></span><b>{i.name}</b><small>{i.kind==='folder'?'Folder':size(i.size)||i.mimeType}</small>{i.uploadedBy?.name&&<em>{i.uploadedBy.name}</em>}</button>{canEdit(i)&&<div className="drive-actions"><button title="Rename / details" onClick={()=>setEdit(i)}><Pencil/></button><button className="danger" title="Delete" onClick={()=>remove(i)}><Trash2/></button></div>}</article>})}</div>
      {!items.length&&<div className="drive-empty">This folder is empty.</div>}
    </div>
    {modal&&<FolderModal projectId={projectId} folder={folder} close={()=>setModal(false)} done={()=>{setModal(false);load()}}/>}
    {edit&&<EditItem item={edit} close={()=>setEdit(null)} done={()=>{setEdit(null);load()}}/>}
  </section>
}

function FolderModal({projectId,folder,close,done}){
  const[name,setName]=useState('');
  async function submit(e){e.preventDefault();await api.post(`/files/projects/${projectId}/folders`,{name,folder});done()}
  return <div className="modal-backdrop" onMouseDown={close}><form className="modal-sheet small-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}><button type="button" className="modal-close" onClick={close}><X/></button><span className="section-label">NEW FOLDER</span><h2>Organize the project.</h2><label><span>Folder name</span><input autoFocus required value={name} onChange={e=>setName(e.target.value)}/></label><button className="primary-btn">Create folder</button></form></div>
}
function EditItem({item,close,done}){
  const[name,setName]=useState(item.name||''),[description,setDescription]=useState(item.description||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function save(e){e.preventDefault();setBusy(true);try{await api.patch(`/files/${item._id}`,{name,description});done()}catch(err){setError(err.response?.data?.message||'Could not update item.')}finally{setBusy(false)}}
  return <div className="modal-backdrop" onMouseDown={close}><form className="modal-sheet small-modal" onSubmit={save} onMouseDown={e=>e.stopPropagation()}><button type="button" className="modal-close" onClick={close}><X/></button><span className="section-label">SHARED DRIVE</span><h2>Edit {item.kind}.</h2><label><span>Name</span><input value={name} onChange={e=>setName(e.target.value)}/></label><label><span>Description</span><textarea value={description} onChange={e=>setDescription(e.target.value)}/></label>{error&&<div className="error">{error}</div>}<button className="primary-btn" disabled={busy}>{busy?'Saving…':'Save changes'}</button></form></div>
}
