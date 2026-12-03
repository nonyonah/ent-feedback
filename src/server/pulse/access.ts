import 'server-only';
import {eq} from 'drizzle-orm';
import {getDb,type Queryable} from '@/server/db/client';
import {workspaceAiSettings} from '@/server/db/schema';
import {getWorkspaceEntitlements} from '@/server/billing/access';
import {features} from '@/lib/features';

/** Feature gate, stored consent and paid entitlement in one check. Every Pulse write and external call revalidates it. */
export async function pulseAllowed(workspaceId:string,db:Queryable=getDb()){
  if(!features.pulse)return false;
  const [setting]=await db.select({enabled:workspaceAiSettings.pulseEnabled}).from(workspaceAiSettings).where(eq(workspaceAiSettings.workspaceId,workspaceId));
  return Boolean(setting?.enabled&&(await getWorkspaceEntitlements(workspaceId,db)).canPulse);
}
