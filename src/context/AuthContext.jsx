import React,{createContext,useContext,useEffect,useState}from'react';
import api from'../services/api';

const C=createContext();
export const useAuth=()=>useContext(C);

export function AuthProvider({children}){
  const[user,setUser]=useState(null);
  const[loading,setLoading]=useState(true);

  useEffect(()=>{
    let mounted=true;
    api.get('/auth/me')
      .then(r=>{if(mounted)setUser(r.data.user)})
      .catch(()=>{})
      .finally(()=>{if(mounted)setLoading(false)});

    const expired=()=>setUser(null);
    window.addEventListener('xynysys:session-expired',expired);
    return()=>{
      mounted=false;
      window.removeEventListener('xynysys:session-expired',expired);
    };
  },[]);

  const login=async(email,password)=>{
    const response=await api.post('/auth/login',{email,password});
    setUser(response.data.user);
  };
  const logout=async()=>{
    const response=await api.post('/auth/logout');
    setUser(null);
    return response.data;
  };

  return <C.Provider value={{user,setUser,loading,login,logout}}>{children}</C.Provider>;
}
