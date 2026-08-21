import mongoose from 'mongoose';

export async function backfillTaskAssignees(){
  const db=mongoose.connection.db;
  if(!db)return;
  try{
    const tasks=db.collection('tasks');
    const cursor=tasks.find({
      assignee:{$ne:null},
      $or:[{assignees:{$exists:false}},{assignees:{$size:0}}]
    });
    let migrated=0;
    for await(const task of cursor){
      await tasks.updateOne({_id:task._id},{$set:{assignees:[task.assignee]}});
      migrated++;
    }
    if(migrated)console.log(`[startup] migrated ${migrated} task(s) to multi-assignee format`);
  }catch(error){
    if(error?.code===26||error?.codeName==='NamespaceNotFound')return;
    throw error;
  }
}
