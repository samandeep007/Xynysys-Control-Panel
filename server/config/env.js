import { z } from 'zod';

const schema=z.object({
  NODE_ENV:z.enum(['development','test','production']).default('development'),
  PORT:z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI:z.string().min(20).refine(value=>{
    if(!value.startsWith('mongodb://'))return false;
    const beforeQuery=value.split('?')[0];
    return /\/xynysys_control$/.test(beforeQuery);
  },{
    message:'MONGODB_URI must use mongodb:// and include /xynysys_control before the query string.'
  }),
  JWT_SECRET:z.string().min(32,'JWT_SECRET must be at least 32 characters.'),
  PAYROLL_DATA_ENCRYPTION_KEY:z.string().min(32,'PAYROLL_DATA_ENCRYPTION_KEY must be at least 32 characters.').optional().default(''),
  CLIENT_ORIGIN:z.string().optional().default(''),
  CLOUDINARY_URL:z.string().optional().default(''),
  CLOUDINARY_CLOUD_NAME:z.string().optional().default(''),
  CLOUDINARY_API_KEY:z.string().optional().default(''),
  CLOUDINARY_API_SECRET:z.string().optional().default(''),
  ADMIN_NAME:z.string().optional().default(''),
  ADMIN_EMAIL:z.string().optional().default(''),
  ADMIN_PASSWORD:z.string().optional().default(''),
  LOG_LEVEL:z.enum(['error','warn','info','debug']).default('info')
}).superRefine((env,ctx)=>{
  if(env.NODE_ENV==='production'){
    if(!env.PAYROLL_DATA_ENCRYPTION_KEY.trim()){
      ctx.addIssue({
        code:z.ZodIssueCode.custom,
        path:['PAYROLL_DATA_ENCRYPTION_KEY'],
        message:'Production requires a dedicated PAYROLL_DATA_ENCRYPTION_KEY for encrypted payroll identity and banking data.'
      });
    }
    const hasCloudinaryUrl=Boolean(env.CLOUDINARY_URL.trim());
    const hasCloudinaryParts=Boolean(
      env.CLOUDINARY_CLOUD_NAME.trim()&&env.CLOUDINARY_API_KEY.trim()&&env.CLOUDINARY_API_SECRET.trim()
    );
    if(!hasCloudinaryUrl&&!hasCloudinaryParts){
      ctx.addIssue({
        code:z.ZodIssueCode.custom,
        path:['CLOUDINARY_URL'],
        message:'Production requires CLOUDINARY_URL or all three CLOUDINARY_* credentials.'
      });
    }
  }
});

function normalizeOrigin(value){
  const text=String(value||'').trim();
  if(!text)return null;
  try{
    const url=new URL(text);
    if(!['http:','https:'].includes(url.protocol))throw new Error();
    return url.origin;
  }catch{
    throw new Error(`Invalid CLIENT_ORIGIN entry: ${text}`);
  }
}

export function readEnvironment(){
  const parsed=schema.safeParse(process.env);
  if(!parsed.success){
    const details=parsed.error.issues.map(issue=>`${issue.path.join('.')||'environment'}: ${issue.message}`);
    const error=new Error(`Invalid environment configuration:\n- ${details.join('\n- ')}`);
    error.code='INVALID_ENVIRONMENT';
    throw error;
  }

  const allowedOrigins=[...new Set(
    parsed.data.CLIENT_ORIGIN.split(',').map(normalizeOrigin).filter(Boolean)
  )];

  return Object.freeze({...parsed.data,allowedOrigins});
}

export const env=readEnvironment();
