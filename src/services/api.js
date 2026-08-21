import axios from 'axios';

const api=axios.create({
  baseURL:'/api',
  withCredentials:true,
  timeout:30000,
  headers:{'X-Requested-With':'XMLHttpRequest'}
});

api.interceptors.response.use(
  response=>{
    if(response.data?.reauthenticate){
      window.dispatchEvent(new CustomEvent('xynysys:session-expired'));
    }
    return response;
  },
  error=>{
    if(error.response?.status===401&&!String(error.config?.url||'').includes('/auth/login')){
      window.dispatchEvent(new CustomEvent('xynysys:session-expired'));
    }
    return Promise.reject(error);
  }
);

export default api;
