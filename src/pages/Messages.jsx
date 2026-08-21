import React,{useEffect,useMemo,useRef,useState}from'react';
import{
  Camera,Check,Clock3,Hash,Image as ImageIcon,MessageSquarePlus,MoreHorizontal,
  Paperclip,Pencil,Plus,Search,Send,Trash2,UserPlus,UserRound,Users,X
}from'lucide-react';
import{useNavigate,useParams}from'react-router-dom';
import api from'../services/api';
import{useAuth}from'../context/AuthContext';
import{useRealtime}from'../context/RealtimeContext';

function Avatar({user,online=false}){
  const initials=(user?.name||'?').split(' ').filter(Boolean).map(x=>x[0]).slice(0,2).join('').toUpperCase();
  return <span className="chat-avatar-wrap"><span className="chat-avatar person">{user?.avatarUrl?<img src={user.avatarUrl} alt={user.name||'Employee'}/>:initials}</span>{online&&<i className="presence-dot"/>}</span>
}

function otherMember(c,me){
  return (c?.members||[]).find(member=>String(member?._id||member)!==String(me?._id));
}
function displayName(c,me){
  if(!c)return'Conversation';
  if(c.type==='direct')return otherMember(c,me)?.name||'Direct message';
  return c.name||'Conversation';
}
function subtitle(c,me){
  if(!c)return'';
  if(c.type==='direct'){
    const o=otherMember(c,me);
    return[o?.title||o?.role,o?.employeeId].filter(Boolean).join(' · ');
  }
  if(c.type==='organization')return'Everyone at Xynysys';
  if(c.type==='team')return c.team?.name||'Team channel';
  return`${c.members?.length||0} members`;
}
function ConversationAvatar({c,me,online}){
  if(c?.type==='direct'){
    const o=otherMember(c,me);
    return <Avatar user={o} online={online.has(String(o?._id))}/>;
  }
  if(c?.avatarUrl)return <span className="chat-avatar-wrap"><img className="chat-avatar channel-photo" src={c.avatarUrl} alt={c.name||'Chat'}/></span>;
  return <span className="chat-avatar channel">{c?.type==='organization'?<Users/>:<Hash/>}</span>
}
function formatMessageTime(value){
  const d=new Date(value),now=new Date();
  const same=d.toDateString()===now.toDateString();
  return same
    ? d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
    : d.toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
}

export default function Messages(){
  const{user}=useAuth(),{socket,online}=useRealtime(),navigate=useNavigate(),{id:routeId}=useParams();
  const[conversations,setConversations]=useState([]),[people,setPeople]=useState([]),[selected,setSelected]=useState(routeId||null);
  const[detail,setDetail]=useState(null),[text,setText]=useState(''),[files,setFiles]=useState([]),[tab,setTab]=useState('chats'),[query,setQuery]=useState('');
  const[modal,setModal]=useState(null),[menuOpen,setMenuOpen]=useState(false),[uploadingAvatar,setUploadingAvatar]=useState(false),[sending,setSending]=useState(false);
  const[error,setError]=useState(''),[typing,setTyping]=useState([]),[messageMenu,setMessageMenu]=useState(null),[editing,setEditing]=useState(null),[editText,setEditText]=useState(''),[imagePreview,setImagePreview]=useState(null);
  const fileRef=useRef(),avatarRef=useRef(),scrollRef=useRef(),typingTimer=useRef();

  const loadConversations=async()=>{
    const r=await api.get('/messages');const list=r.data.conversations||[];setConversations(list);
    if(!selected&&list.length){setSelected(list[0]._id);navigate(`/messages/${list[0]._id}`,{replace:true})}
  };
  const loadPeople=async()=>{
    try{const r=await api.get('/messages/people');setPeople(r.data.people||[])}
    catch{const r=await api.get('/people/directory');setPeople(r.data.users||[])}
  };
  const loadConversation=async id=>{
    if(!id){setDetail(null);return}
    try{const r=await api.get(`/messages/${id}`);setDetail(r.data.conversation);setError('')}
    catch(e){setDetail(null);setError(e.response?.data?.message||'Could not open this conversation.')}
  };

  useEffect(()=>{loadConversations();loadPeople()},[]);
  useEffect(()=>{
    if(!socket)return;
    const onCreated=({user:person})=>{
      if(!person||String(person._id)===String(user._id))return;
      setPeople(current=>current.some(x=>String(x._id)===String(person._id))?current:[...current,person].sort((a,b)=>a.name.localeCompare(b.name)));
    };
    socket.on('people:created',onCreated);
    return()=>socket.off('people:created',onCreated);
  },[socket,user._id]);
  useEffect(()=>{if(tab==='people')loadPeople()},[tab]);
  useEffect(()=>{if(routeId&&routeId!==selected)setSelected(routeId)},[routeId]);
  useEffect(()=>{
    if(!selected)return;
    loadConversation(selected);
    socket?.emit('conversation:join',selected);

    const onNew=payload=>{
      if(String(payload.conversationId)!==String(selected))return;
      setDetail(current=>current?{...current,messages:[...(current.messages||[]),payload.message]}:current);
    };
    const onUpdated=payload=>{
      if(String(payload.conversationId)!==String(selected))return;
      setDetail(current=>current?{...current,messages:(current.messages||[]).map(m=>String(m._id)===String(payload.message._id)?payload.message:m)}:current);
    };
    const onDeleted=payload=>{
      if(String(payload.conversationId)!==String(selected))return;
      setDetail(current=>current?{...current,messages:(current.messages||[]).map(m=>String(m._id)===String(payload.messageId)?{...m,body:'',attachments:[],deletedAt:payload.deletedAt}:m)}:current);
    };
    const onTyping=payload=>{
      if(String(payload.conversationId)!==String(selected))return;
      setTyping(current=>{
        const others=current.filter(x=>String(x._id)!==String(payload.user._id));
        return payload.typing?[...others,payload.user]:others;
      });
    };
    const onConversationUpdated=payload=>{
      if(String(payload.conversationId)!==String(selected))return;
      setDetail(current=>current?{...current,...payload.patch}:current);
      setConversations(current=>current.map(c=>String(c._id)===String(payload.conversationId)?{...c,...payload.patch}:c));
    };

    socket?.on('message:new',onNew);
    socket?.on('message:updated',onUpdated);
    socket?.on('message:deleted',onDeleted);
    socket?.on('typing:update',onTyping);
    socket?.on('conversation:updated',onConversationUpdated);

    return()=>{
      socket?.emit('conversation:leave',selected);
      socket?.off('message:new',onNew);
      socket?.off('message:updated',onUpdated);
      socket?.off('message:deleted',onDeleted);
      socket?.off('typing:update',onTyping);
      socket?.off('conversation:updated',onConversationUpdated);
    }
  },[selected,socket]);

  useEffect(()=>{requestAnimationFrame(()=>{if(scrollRef.current)scrollRef.current.scrollTop=scrollRef.current.scrollHeight})},[detail?.messages?.length]);

  const filteredConversations=useMemo(()=>{
    const q=query.toLowerCase().trim();return conversations.filter(c=>!q||displayName(c,user).toLowerCase().includes(q));
  },[conversations,query,user]);
  const filteredPeople=useMemo(()=>{
    const q=query.toLowerCase().trim();return people.filter(p=>String(p._id)!==String(user._id)&&(!q||`${p.name} ${p.title||''} ${p.employeeId||''}`.toLowerCase().includes(q)));
  },[people,query,user]);

  const canChangeChatPhoto=detail&&detail.type!=='direct'&&(user.role==='Admin'||(detail.type==='group'&&String(detail.createdBy?._id||detail.createdBy)===String(user._id))||(detail.type==='team'&&['Project Manager','Lead'].includes(user.role)));
  const canDeleteForEveryone=detail&&detail.type==='group'&&(user.role==='Admin'||String(detail.createdBy?._id||detail.createdBy)===String(user._id));

  const openConversation=id=>{setSelected(id);setMenuOpen(false);setMessageMenu(null);setError('');navigate(`/messages/${id}`)};
  async function openDirect(person){
    try{const r=await api.post('/messages/direct',{userId:person._id});await loadConversations();openConversation(r.data.conversation._id);setTab('chats')}
    catch(e){setError(e.response?.data?.message||'Could not open this conversation.')}
  }
  async function send(e){
    e?.preventDefault();if(!selected||(!text.trim()&&!files.length)||sending)return;
    setSending(true);setError('');
    try{
      const fd=new FormData();fd.append('body',text.trim());files.forEach(file=>fd.append('files',file));
      await api.post(`/messages/${selected}/messages`,fd);
      setText('');setFiles([]);if(fileRef.current)fileRef.current.value='';
      socket?.emit('typing:stop',selected);
      await loadConversations();
    }catch(err){setError(err.response?.data?.message||'Could not send this message.')}
    finally{setSending(false)}
  }
  function type(value){
    setText(value);if(!selected||!socket)return;
    socket.emit('typing:start',selected);clearTimeout(typingTimer.current);
    typingTimer.current=setTimeout(()=>socket.emit('typing:stop',selected),900);
  }
  async function saveEdit(message){
    try{await api.patch(`/messages/${selected}/messages/${message._id}`,{body:editText});setEditing(null);setEditText('');setMessageMenu(null)}
    catch(e){setError(e.response?.data?.message||'Could not edit this message.')}
  }
  async function deleteMessage(message){
    if(!window.confirm('Delete this message?'))return;
    try{await api.delete(`/messages/${selected}/messages/${message._id}`);setMessageMenu(null)}
    catch(e){setError(e.response?.data?.message||'Could not delete this message.')}
  }
  function viewProfile(sender){
    const id=sender?._id||sender;if(!id)return;
    setMessageMenu(null);
    navigate(String(id)===String(user._id)?'/profile':`/people/${id}`);
  }
  async function deleteChat(everyone=false){
    if(!window.confirm(everyone?'Delete this group for everyone?':'Remove this chat from your list?'))return;
    try{await api.delete(`/messages/${selected}`,{params:{everyone}});setConversations(v=>v.filter(c=>String(c._id)!==String(selected)));setSelected(null);setDetail(null);navigate('/messages')}
    catch(e){setError(e.response?.data?.message||'Could not delete this chat.')}
  }
  async function changeChatAvatar(file){
    if(!file)return;setUploadingAvatar(true);setError('');
    try{const fd=new FormData();fd.append('avatar',file);const r=await api.post(`/messages/${selected}/avatar`,fd);setDetail(v=>({...v,avatarUrl:r.data.avatarUrl}));setConversations(v=>v.map(c=>String(c._id)===String(selected)?{...c,avatarUrl:r.data.avatarUrl}:c))}
    catch(e){setError(e.response?.data?.message||'Could not change chat photo.')}
    finally{setUploadingAvatar(false);if(avatarRef.current)avatarRef.current.value=''}
  }

  return <div className="content-page messages-page">
    <header className="page-heading"><div><span className="section-label">COMMUNICATION</span><h1>Messages</h1><p>Realtime conversations, team channels, images and shared files—connected to employee profiles.</p></div><div className="message-page-actions"><button className="message-action secondary" onClick={()=>setTab('people')}><UserPlus/>People</button><button className="message-action primary" onClick={()=>setModal('group')}><MessageSquarePlus/>New group</button></div></header>
    {error&&<div className="chat-error-banner">{error}</div>}
    <section className={`surface teams-chat-shell ${selected?'thread-open':''}`}>
      <aside className="teams-chat-sidebar">
        <div className="chat-side-tabs"><button className={tab==='chats'?'active':''} onClick={()=>setTab('chats')}>Chats</button><button className={tab==='people'?'active':''} onClick={()=>setTab('people')}>People</button></div>
        <div className="chat-search"><Search/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder={tab==='chats'?'Search chats':'Search people'}/></div>
        <div className="chat-side-list">{tab==='chats'?filteredConversations.map(c=><button className={`chat-list-item ${String(selected)===String(c._id)?'active':''}`} onClick={()=>openConversation(c._id)} key={c._id}><ConversationAvatar c={c} me={user} online={online}/><span className="chat-list-copy"><b>{displayName(c,user)}</b><small>{subtitle(c,user)}</small></span></button>):filteredPeople.map(p=><button className="chat-list-item" onClick={()=>openDirect(p)} key={p._id}><Avatar user={p} online={online.has(String(p._id))}/><span className="chat-list-copy"><b>{p.name}</b><small>{p.title||p.role} · {p.employeeId||''}</small></span></button>)}</div>
      </aside>
      <main className="teams-thread">{detail?<><header className="teams-thread-head"><button className="mobile-back" onClick={()=>{setSelected(null);setDetail(null);navigate('/messages')}}>‹</button><ConversationAvatar c={detail} me={user} online={online}/><div className="thread-title"><h2>{displayName(detail,user)}</h2><p>{subtitle(detail,user)}</p></div><div className="thread-menu-wrap"><button className="thread-menu-btn" onClick={()=>setMenuOpen(v=>!v)}><MoreHorizontal/></button>{menuOpen&&<div className="thread-menu">{detail.type==='direct'&&<button onClick={()=>viewProfile(otherMember(detail,user))}><UserRound/>View profile</button>}{canChangeChatPhoto&&<><input ref={avatarRef} hidden type="file" accept="image/*" onChange={e=>changeChatAvatar(e.target.files?.[0])}/><button onClick={()=>avatarRef.current?.click()}><Camera/>{uploadingAvatar?'Uploading…':'Change chat photo'}</button></>}{!['organization','team'].includes(detail.type)&&<button className="danger" onClick={()=>deleteChat(false)}><Trash2/>Delete for me</button>}{canDeleteForEveryone&&<button className="danger" onClick={()=>deleteChat(true)}><Trash2/>Delete for everyone</button>}</div>}</div></header>
        <div className="teams-message-stream" ref={scrollRef}>{(detail.messages||[]).map(message=>{
          const mine=String(message.sender?._id||message.sender)===String(user._id),deleted=Boolean(message.deletedAt),open=String(messageMenu)===String(message._id);
          return <article className={`teams-message ${mine?'sent':'received'}`} key={message._id}>{!mine&&<Avatar user={message.sender} online={online.has(String(message.sender?._id))}/>}<div className="message-bubble-wrap"><div className="teams-message-meta">{!mine&&<b>{message.sender?.name||'Employee'}</b>}<span><Clock3/>{formatMessageTime(message.createdAt)}{message.editedAt&&!deleted?' · edited':''}</span></div>
            {editing===message._id?<div className="message-edit-box"><textarea value={editText} onChange={e=>setEditText(e.target.value)}/><div><button onClick={()=>{setEditing(null);setEditText('')}}>Cancel</button><button className="save" onClick={()=>saveEdit(message)}><Check/>Save</button></div></div>:
            <button type="button" className={`message-bubble ${deleted?'deleted':''}`} onClick={()=>!deleted&&setMessageMenu(open?null:message._id)}>{deleted?<p className="deleted-copy">Message deleted</p>:<>{message.body&&<p>{message.body}</p>}{message.attachments?.length>0&&<div className="chat-attachments">{message.attachments.map((a,i)=>a.type?.startsWith('image/')?<button type="button" className="chat-image-link" key={i} onClick={e=>{e.stopPropagation();setImagePreview(a)}}><img className="chat-image" src={a.url} alt={a.name}/><small>{a.name}</small></button>:<a key={i} href={a.url} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}><Paperclip/>{a.name}</a>)}</div>}</>}</button>}
            {open&&!deleted&&<div className={`message-options ${mine?'right':'left'}`}><button onClick={()=>viewProfile(message.sender)}><UserRound/>Profile</button>{mine&&<button onClick={()=>{setEditing(message._id);setEditText(message.body||'');setMessageMenu(null)}}><Pencil/>Edit</button>}{(mine||user.role==='Admin')&&<button className="danger" onClick={()=>deleteMessage(message)}><Trash2/>Delete</button>}</div>}
          </div>{mine&&<Avatar user={message.sender} online={online.has(String(message.sender?._id))}/>}</article>
        })}{typing.length>0&&<div className="typing-indicator">{typing.map(x=>x.name).join(', ')} typing…</div>}</div>
        <form className="teams-composer" onSubmit={send}>{files.length>0&&<div className="composer-files">{files.map((file,i)=><span className="file-chip" key={`${file.name}-${i}`}>{file.type?.startsWith('image/')?<ImageIcon/>:<Paperclip/>}{file.name}<button type="button" onClick={()=>setFiles(v=>v.filter((_,x)=>x!==i))}>×</button></span>)}</div>}<div className="composer-row"><input ref={fileRef} hidden type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip" onChange={e=>setFiles(Array.from(e.target.files||[]))}/><button type="button" className="composer-tool" onClick={()=>fileRef.current?.click()}><Paperclip/></button><textarea value={text} onChange={e=>type(e.target.value)} placeholder="Type a message" onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send(e)}}}/><button className="message-send-button" disabled={sending||(!text.trim()&&!files.length)}><Send/>{sending?'Sending…':'Send'}</button></div></form></>:<div className="chat-empty-state"><MessageSquarePlus/><h2>Select a conversation</h2><p>Choose a chat or click a person to start a direct message.</p></div>}</main>
    </section>
    {imagePreview&&<div className="chat-lightbox" onClick={()=>setImagePreview(null)}><button onClick={()=>setImagePreview(null)}>×</button><img src={imagePreview.url} alt={imagePreview.name}/><span>{imagePreview.name}</span></div>}{modal==='group'&&<GroupModal close={()=>setModal(null)} done={async id=>{setModal(null);await loadConversations();if(id)openConversation(id)}}/>}
  </div>
}

function GroupModal({close,done}){
  const[name,setName]=useState(''),[people,setPeople]=useState([]),[selected,setSelected]=useState([]),[query,setQuery]=useState(''),[error,setError]=useState('');
  useEffect(()=>{api.get('/messages/people').then(r=>setPeople(r.data.people||[])).catch(()=>api.get('/people/directory').then(r=>setPeople(r.data.users||[])))},[]);
  const shown=people.filter(p=>!query||`${p.name} ${p.title||''}`.toLowerCase().includes(query.toLowerCase()));
  async function submit(e){e.preventDefault();try{const r=await api.post('/messages/groups',{name,memberIds:selected});done(r.data.group?._id)}catch(err){setError(err.response?.data?.message||'Could not create group.')}}
  return <div className="modal-backdrop" onMouseDown={close}><form className="modal-sheet group-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}><button className="modal-close" type="button" onClick={close}><X/></button><span className="section-label">NEW GROUP</span><h2>Create a focused conversation.</h2><label><span>Group name</span><input required value={name} onChange={e=>setName(e.target.value)}/></label><label><span>Find people</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search employees…"/></label><div className="group-member-grid">{shown.map(p=>{const checked=selected.includes(p._id);return <button type="button" className={`group-member-option ${checked?'selected':''}`} onClick={()=>setSelected(v=>checked?v.filter(id=>id!==p._id):[...v,p._id])} key={p._id}><Avatar user={p}/><span><b>{p.name}</b><small>{p.title||p.role} · {p.employeeId||''}</small></span><i>{checked?'✓':''}</i></button>})}</div>{error&&<div className="error">{error}</div>}<button className="primary-btn"><Plus/>Create group</button></form></div>
}
