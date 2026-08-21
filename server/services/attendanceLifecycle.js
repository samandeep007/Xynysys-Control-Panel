import TimeEntry from '../models/TimeEntry.js';
import { audit } from '../utils/audit.js';

export function activityDuration(activity,fallbackEnd){
  const end=activity.endedAt||fallbackEnd;
  return Math.max(0,Math.round((new Date(end)-new Date(activity.startedAt))/60000));
}

export function computeAttendance(entry,now=new Date()){
  const end=entry.clockOut||now;
  const total=Math.max(0,Math.round((new Date(end)-new Date(entry.clockIn))/60000));
  const legacyBreakMinutes=(entry.breaks||[]).reduce((sum,b)=>{
    const bEnd=b.endedAt||((entry.status==='Open')?now:end);
    return sum+Math.max(0,Math.round((new Date(bEnd)-new Date(b.startedAt))/60000));
  },0);
  const activities=(entry.activities||[]).map(a=>{
    const raw=typeof a.toObject==='function'?a.toObject():a;
    return {...raw,durationMinutes:activityDuration(raw,(entry.status==='Open')?now:end)};
  });
  const codedBreakMinutes=activities.filter(a=>a.countsAsWork===false).reduce((sum,a)=>sum+a.durationMinutes,0);
  const breakMinutes=legacyBreakMinutes+codedBreakMinutes;
  const activityMinutes=activities.reduce((sum,a)=>sum+a.durationMinutes,0);
  return {totalMinutes:total,breakMinutes,activityMinutes,netMinutes:Math.max(0,total-breakMinutes),activities};
}

export async function closeOpenShift({user,req,at=new Date(),note='',reason='clock-out',status='Closed',editedBy=null,editReason=''}) {
  const entry=await TimeEntry.findOne({user:user._id,status:'Open'});
  if(!entry)return null;

  const clockOutAt=new Date(at);
  if(Number.isNaN(clockOutAt.getTime())||clockOutAt<=new Date(entry.clockIn)){
    const err=new Error('Clock-out must be after clock-in.');
    err.status=400;
    throw err;
  }

  const before={
    clockIn:entry.clockIn,
    clockOut:entry.clockOut,
    status:entry.status,
    totalMinutes:entry.totalMinutes,
    breakMinutes:entry.breakMinutes,
    netMinutes:entry.netMinutes
  };

  const activeBreak=[...(entry.breaks||[])].reverse().find(b=>!b.endedAt);
  if(activeBreak)activeBreak.endedAt=clockOutAt;

  const activeActivity=[...(entry.activities||[])].reverse().find(a=>!a.endedAt);
  if(activeActivity){
    activeActivity.endedAt=clockOutAt;
    activeActivity.durationMinutes=activityDuration(activeActivity,clockOutAt);
  }

  entry.activities.push({
    startedAt:clockOutAt,
    endedAt:clockOutAt,
    type:'Shift',
    code:'CLK-OUT',
    note:reason==='account-signout'?'Shift completed at account sign out':'Shift completed',
    countsAsWork:true,
    durationMinutes:0
  });
  entry.clockOut=clockOutAt;
  entry.status=status;
  entry.note=String(note??entry.note??'').trim().slice(0,500);
  Object.assign(entry,computeAttendance(entry,clockOutAt));

  if(editedBy){
    entry.editedBy=editedBy;
    entry.editedAt=new Date();
    entry.editReason=String(editReason||reason).trim().slice(0,500);
    entry.adjustmentHistory.push({
      adjustedBy:editedBy,
      adjustedAt:new Date(),
      reason:entry.editReason,
      before,
      after:{
        clockIn:entry.clockIn,
        clockOut:entry.clockOut,
        status:entry.status,
        totalMinutes:entry.totalMinutes,
        breakMinutes:entry.breakMinutes,
        netMinutes:entry.netMinutes
      }
    });
  }

  await entry.save();

  if(activeActivity){
    await audit({
      req,
      action:'Attendance activity auto-ended',
      detail:`${user.name}'s ${activeActivity.type.toLowerCase()} (${activeActivity.code}) ended automatically after ${activeActivity.durationMinutes} minute${activeActivity.durationMinutes===1?'':'s'}.`,
      entityType:'TimeEntry',
      entityId:entry._id,
      metadata:{activityId:activeActivity._id,type:activeActivity.type,code:activeActivity.code,durationMinutes:activeActivity.durationMinutes,countsAsWork:activeActivity.countsAsWork,reason}
    });
  }

  const action=reason==='account-signout'?'Clocked out at account sign out':reason==='admin-force-close'?'Attendance shift force-closed':'Clocked out';
  await audit({
    req,
    action,
    detail:`${user.name} completed a ${(entry.netMinutes/60).toFixed(2)}h shift.`,
    entityType:'TimeEntry',
    entityId:entry._id,
    metadata:{netMinutes:entry.netMinutes,clockOutAt,reason}
  });

  return {...entry.toObject(),...computeAttendance(entry,clockOutAt)};
}
