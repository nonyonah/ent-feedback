import {scheduled,queue,enqueue,type SchedulerEnv} from './worker';
export default {
 scheduled,
 queue:(batch,env)=>queue(batch,env),
 fetch:enqueue,
} satisfies ExportedHandler<SchedulerEnv>;
