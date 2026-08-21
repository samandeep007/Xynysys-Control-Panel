import mongoose from 'mongoose';

export async function normalizeTeamHierarchy(){
  const db=mongoose.connection.db;
  if(!db)return;

  const teams=db.collection('teams');
  const users=db.collection('users');

  let teamRows=[];
  try{
    teamRows=await teams.find({}).toArray();
  }catch(error){
    if(error?.code===26||error?.codeName==='NamespaceNotFound')return;
    throw error;
  }

  let normalized=0;

  for(const team of teamRows){
    let manager=team.manager||null;
    let lead=team.lead||null;
    let dirty=false;

    // Legacy team.lead sometimes stored the Project Manager.
    if(!manager&&lead){
      const legacy=await users.findOne(
        {_id:lead},
        {projection:{role:1}}
      );

      if(legacy?.role==='Project Manager'){
        manager=legacy._id;
        lead=null;
        dirty=true;
      }
    }

    // Recover exactly one existing active Team Lead when the team has no lead.
    if(!lead){
      const leads=await users.find(
        {team:team._id,role:'Lead',active:true},
        {projection:{_id:1}}
      ).limit(2).toArray();

      if(leads.length===1){
        lead=leads[0]._id;
        dirty=true;
      }
    }

    if(manager){
      // Project Managers govern teams; they do not sit beneath the team.
      await users.updateOne(
        {_id:manager},
        {$unset:{team:'',manager:''}}
      );
    }

    if(lead){
      await users.updateOne(
        {_id:lead},
        {$set:{
          team:team._id,
          manager:manager,
          role:'Lead',
          title:'Team Lead'
        }}
      );

      // Members and Interns report to the single Team Lead.
      await users.updateMany(
        {
          team:team._id,
          _id:{$ne:lead},
          role:{$in:['Member','Intern']}
        },
        {$set:{manager:lead}}
      );
    }

    if(dirty){
      await teams.updateOne(
        {_id:team._id},
        {$set:{manager,lead}}
      );
      normalized+=1;
    }
  }

  if(normalized){
    console.log(`[startup] normalized ${normalized} team hierarchy record(s)`);
  }
}
