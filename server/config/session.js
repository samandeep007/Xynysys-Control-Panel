import { env } from './env.js';

export const SESSION_COOKIE='portal_token';

export function sessionCookieOptions(){
  return {
    httpOnly:true,
    secure:env.NODE_ENV==='production',
    sameSite:'strict',
    maxAge:1000*60*60*10,
    path:'/'
  };
}

export function clearSessionCookieOptions(){
  const {maxAge,...rest}=sessionCookieOptions();
  return rest;
}
