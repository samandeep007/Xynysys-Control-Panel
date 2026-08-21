import { runScheduledPayroll } from './payrollService.js';
let timer=null;
async function tick(){try{const result=await runScheduledPayroll();if(result.generated)console.log(`[payroll] generated ${result.generated} scheduled draft(s)`)}catch(error){console.error('[payroll] scheduled generation failed',{message:error.message})}}
export function startPayrollScheduler(){if(timer)return timer;tick();timer=setInterval(tick,60*60*1000);timer.unref?.();return timer}
export function stopPayrollScheduler(){if(timer)clearInterval(timer);timer=null}
