import {cleanDeletedWorkspaceFiles} from '@/server/workspace-cleanup';
import {processIntegrationJobs} from '@/server/connected-apps/worker';
import {processRoadmapJobs} from '@/server/roadmap/emails';
import {processChangelogJobs} from '@/server/changelog/worker';
import {cleanChatUploads} from '@/server/chat/uploads';
import {processChatJobs} from '@/server/chat/notifications';
import { timingSafeEqual } from "node:crypto";
import { processNotificationJobs } from "@/server/notification-worker";

import {enqueueLifecycleEmails,processLifecycleEmails} from "@/server/lifecycle-email-worker";
import {cleanExpiredAttachments} from "@/server/attachment-cleanup";
import {processTrialEmails,enqueuePrepaidReminders} from '@/server/billing/trial-emails';
import {processWeeklySummaries} from '@/server/ai/weekly-jobs';
import {processClassificationJob} from '@/server/ai/classification-jobs';
import {maintenanceProgress,parseMaintenanceStage,type MaintenanceStage} from '@/lib/maintenance-stages';
import {boundedBody} from '@/server/connected-apps/security';
import {maintenanceFollowup} from '@/server/maintenance-followup';

export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = secret && secret.length >= 32 ? Buffer.from(`Bearer ${secret}`) : null;
  const received = Buffer.from(request.headers.get("authorization") ?? "");
  if (!expected || expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers:{"Cache-Control":"no-store"} });
  }
  let stage:MaintenanceStage|undefined;
  try{
    const text=request.body?await boundedBody(request,1024):'';
    if(text.trim())stage=parseMaintenanceStage(JSON.parse(text));
  }catch{return Response.json({error:'Invalid maintenance stage'},{status:400,headers:{'Cache-Control':'no-store'}});}
  if(stage&&process.env.MAINTENANCE_BACKLOG_REVIEWED!=='true')return Response.json({error:'Maintenance backlog review required before activation'},{status:409,headers:{'Cache-Control':'no-store'}});
  try {
    if(stage){
      const runners={
        lifecycleQueue:()=>enqueueLifecycleEmails(3),prepaidQueue:()=>enqueuePrepaidReminders(3),
        notifications:()=>processNotificationJobs(1),chat:()=>processChatJobs(1),lifecycle:()=>processLifecycleEmails(1),
        trial:()=>processTrialEmails(1),integrations:()=>processIntegrationJobs(1),roadmap:()=>processRoadmapJobs(1),
        changelog:()=>processChangelogJobs(),weekly:()=>processWeeklySummaries(),classification:()=>processClassificationJob(),
        cleanup:()=>cleanExpiredAttachments(3),workspaceFiles:()=>cleanDeletedWorkspaceFiles(3),chatUploads:()=>cleanChatUploads(),
      };
      const result=await runners[stage]();
      const retryAfterSeconds=await maintenanceFollowup(stage,result);
      return Response.json({stage,result,progress:maintenanceProgress(result),retryAfterSeconds},{headers:{'Cache-Control':'no-store'}});
    }
    const started=Date.now();
    const lifecycleQueue=await enqueueLifecycleEmails(3);
    const prepaidQueue=await enqueuePrepaidReminders(3);
    const notifications=await processNotificationJobs(1);
    const chat=await processChatJobs(1);
    const lifecycle=await processLifecycleEmails(1);
    // A trial job may make two 15s provider calls. Leave room for cleanup on
    // the host's 60s request budget; deferred jobs stay pending for the next tick.
    const trial=Date.now()-started<20_000?await processTrialEmails(1):{configured:notifications.configured,skipped:true};
    const integrations=Date.now()-started<25_000?await processIntegrationJobs(1):{skipped:true};
    const roadmap=Date.now()-started<35_000?await processRoadmapJobs(1):{configured:notifications.configured,skipped:true};
    const changelog=Date.now()-started<40_000?await processChangelogJobs():{skipped:true};
    const weekly=Date.now()-started<45_000?await processWeeklySummaries():{skipped:true};
    const classification=Date.now()-started<45_000?await processClassificationJob():{skipped:true};
    // Expired uploads and spent rate-limit windows are only reclaimed here.
    const cleanup=await cleanExpiredAttachments(3);if(Date.now()-started<45000)await cleanDeletedWorkspaceFiles(3);if(Date.now()-started<45000)await cleanChatUploads();
    const ready=notifications.configured&&(!lifecycleQueue.enabled||lifecycle.configured);
    return Response.json({integrations,roadmap,changelog,weekly,classification,chat,notifications,prepaidQueue,lifecycleQueue,lifecycle,trial,cleanup},{status:ready&&trial.configured?200:503,headers:{"Cache-Control":"no-store"}});
  } catch {
    return Response.json({error:"Notification maintenance could not complete."},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}

// Vercel Cron calls GET; the Cloudflare bridge/maintenance clients use POST.
// Both paths require the same bearer secret and never return cacheable results.
export async function GET(request:Request){return POST(request);}
