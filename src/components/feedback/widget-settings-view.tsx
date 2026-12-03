"use client";
import {LensSettingsFields} from "@/components/feedback/lens-settings";
import {LoadFailure} from '@/components/ui/load-failure';
import {SettingsActions,SettingsLoading,SettingsSaveFeedback} from '@/components/feedback/settings-layout';

import {toastManager} from "@/components/ui/toast";
import {WidgetPreviewButton} from "@/components/feedback/widget-preview-button";
import {ErrorNotice} from "@/components/ui/error-notice";
import Link from "next/link";
import {Button} from "@/components/ui/button";
import {Switch} from "@/components/ui/switch";
import {Textarea} from "@/components/ui/textarea";
import {Select, SelectTrigger, SelectValue, SelectPopup, SelectItem} from "@/components/ui/select";
import {useProject, type WidgetSettings, type LensSettingsValue} from "@/components/feedback/project-provider";
import {SettingsPage, SettingGroup, SettingRow} from "@/components/feedback/settings-layout";
import {features} from "@/lib/features";
import {ActionButton} from "@/components/ui/action-button";
import * as React from "react";

type Draft = {widget: WidgetSettings; lens: LensSettingsValue; maskSelectors: string[]};
type DraftState = {workspaceId: string; value: Draft; saved: string};

const maskText = (value: LensSettingsValue) => value.maskSelectors.join("\n");
const maskList = (value: string) => value.split("\n").map(line => line.trim()).filter(Boolean).slice(0, 50);

/** One load and one save for the whole Widget page: widget rows and Lens rows together. */
export function WidgetSettingsView(){
 const {project,widgetSettings,lensSettings,updateWidgetPageSettings,settingsPending,settingsReady,settingsError,settingsSaveError,retrySettings}=useProject();
 const [draftState,setDraftState]=React.useState<DraftState|null>(null);
 const [masks,setMasks]=React.useState<{workspaceId: string; value: string}|null>(null);
 const [state,setState]=React.useState<"idle"|"saving"|"saved"|"error">("idle");
 const saved: Draft={widget:widgetSettings,lens:lensSettings,maskSelectors:lensSettings.maskSelectors};
 const current=draftState?.workspaceId===project.id?draftState.value:saved;
 const maskValue=masks?.workspaceId===project.id?masks.value:maskText(current.lens);
 const snapshot=JSON.stringify({widget:current.widget,lens:{...current.lens,maskSelectors:maskList(maskValue)}});
 const dirty=snapshot!==JSON.stringify({widget:saved.widget,lens:saved.lens});
 const editable=settingsReady&&project.role!=="member";
 function reset(){setDraftState(null);setMasks(null);setState("idle");}
 function setWidget<K extends keyof WidgetSettings>(key: K, value: WidgetSettings[K]){setState("idle");setDraftState({workspaceId:project.id,value:{...current,widget:{...current.widget,[key]:value}},saved:JSON.stringify(saved)});}
 function setLens<K extends keyof LensSettingsValue>(key: K, value: LensSettingsValue[K]){setState("idle");setDraftState({workspaceId:project.id,value:{...current,lens:{...current.lens,[key]:value}},saved:JSON.stringify(saved)});}
 function setMaskValue(value: string){setState("idle");setDraftState({workspaceId:project.id,value:{...current,lens:{...current.lens,maskSelectors:maskList(value)}},saved:JSON.stringify(saved)});setMasks({workspaceId:project.id,value});}
 async function save(){
  setState("saving");
  try{
   const result=await updateWidgetPageSettings({widget:{...current.widget,greeting:current.widget.greeting.trim()},lens:{...current.lens,maskSelectors:maskList(maskValue)}});
   if(!result){setState("error");return;}
   setState("saved");toastManager.add({type:"success",title:"Settings saved"});setDraftState(null);setMasks(null);
  }catch{setState("error");}
 }
 const busy=settingsPending||state==="saving";

 return <SettingsPage title="Widget"><p className="-mt-5 px-4 text-[13px] leading-5 text-muted-foreground">Manage what visitors can share and how your widget welcomes them.</p>{!settingsReady&&!settingsError&&<SettingsLoading/>}{project.role==='member'&&<p className="px-4 text-sm text-muted-foreground">You don’t have access to change this workspace’s widget settings.</p>}{settingsError&&<LoadFailure resource="widget settings" onRetry={retrySettings} refresh={settingsReady}/>}
 <form onSubmit={event=>{event.preventDefault();if(dirty&&!busy)void save();}} aria-label="Workspace widget settings" className="contents"><fieldset disabled={busy||!editable} className="contents">
  <div className="flex flex-col gap-3"><SettingGroup title="Feedback collection"><SettingRow title="Allow new feedback" description={current.widget.enabled?"Your widget is accepting new feedback.":"New feedback is paused. Your settings are kept."}><Switch aria-label="Allow new feedback" checked={current.widget.enabled} onCheckedChange={value=>setWidget("enabled",value)}/></SettingRow></SettingGroup><p className="px-4 text-[13px] leading-[1.5] text-muted-foreground">Everything below stays editable while this is off, so you can prepare before opening the doors.</p></div>
  <div className="flex flex-col gap-3"><SettingGroup title="Pages"><SettingRow title="Changelog" description="Show your published changelog updates in the widget."><Switch aria-label="Show changelog in widget" checked={current.widget.showChangelog} onCheckedChange={value=>setWidget("showChangelog",value)}/></SettingRow></SettingGroup><p className="px-4 text-[13px] leading-[1.5] text-muted-foreground">Pages appear in the widget navigation. Changelog entries only show once they’re published.</p></div>
  <div className="flex flex-col gap-3"><SettingGroup title="Visitor details"><SettingRow title="Ask for visitor details" description="Controls contact prompts for anonymous feedback and live chat."><Select items={[{label:"Don’t ask",value:"none"},{label:"Optional",value:"optional"},{label:"Required",value:"required"}]} value={current.widget.details} onValueChange={value=>{if(value)setWidget("details",value as WidgetSettings["details"]);}}><SelectTrigger aria-label="Ask for visitor details" className="h-8 w-32 min-w-0 rounded-full border-0 bg-control-quiet shadow-none"><SelectValue/></SelectTrigger><SelectPopup><SelectItem value="none">Don’t ask</SelectItem><SelectItem value="optional">Optional</SelectItem><SelectItem value="required">Required</SelectItem></SelectPopup></Select></SettingRow><div className="mx-4 border-t border-border/60"/><SettingRow title="Email" description="Lets your team follow up when email delivery is connected."><Switch aria-label="Collect visitor email" checked={current.widget.email} onCheckedChange={value=>setWidget("email",value)}/></SettingRow><div className="mx-4 border-t border-border/60"/><SettingRow title="Name" description="Adds a display name to the feedback."><Switch aria-label="Collect visitor name" checked={current.widget.name} onCheckedChange={value=>setWidget("name",value)}/></SettingRow></SettingGroup><p className="px-4 text-[13px] leading-[1.5] text-muted-foreground">Details are self-declared and are not a verified sign-in.</p></div>
  <div className="flex flex-col gap-3"><SettingGroup title="Greeting"><div className="p-4"><div className="mb-3 flex items-center justify-between"><label htmlFor="widget-greeting" className="text-[13px] font-medium">Greeting message</label><Button disabled variant="ghost" size="xs" onMouseDown={event=>event.preventDefault()} onClick={()=>setWidget("greeting","")}>Default</Button></div><Textarea disabled className="bg-control-quiet shadow-none" id="widget-greeting" maxLength={160} placeholder="Share an idea." value={current.widget.greeting} onChange={event=>setWidget("greeting",event.target.value)}/><p role="status" className="mt-2 text-[13px] text-muted-foreground">Greeting customization is currently disabled.</p></div></SettingGroup><p className="px-4 text-[13px] leading-[1.5] text-muted-foreground">The widget Home page uses a standard greeting. Conversations open directly to messages.</p></div>
  <div className="flex flex-col gap-3"><SettingGroup title="Reply time"><SettingRow title="Reply expectation" description="Automatic shows no estimate until reply history is available."><Select items={[{label:"Automatic",value:"automatic"},{label:"Within a day",value:"day"},{label:"A few days",value:"days"},{label:"Within a week",value:"week"}]} value={current.widget.replyTime} onValueChange={value=>{if(value)setWidget("replyTime",value as WidgetSettings["replyTime"]);}}><SelectTrigger aria-label="Reply expectation" className="h-8 w-36 min-w-0 rounded-full border-0 bg-control-quiet shadow-none"><SelectValue/></SelectTrigger><SelectPopup><SelectItem value="automatic">Automatic</SelectItem><SelectItem value="day">Within a day</SelectItem><SelectItem value="days">A few days</SelectItem><SelectItem value="week">Within a week</SelectItem></SelectPopup></Select></SettingRow></SettingGroup><p className="px-4 text-[13px] leading-[1.5] text-muted-foreground">Sets the expectation shown to customers. It does not change routing or team availability.</p></div>
  {features.lens&&project.role!=='member'?<div id="lens" aria-label="Lens settings" className="flex min-w-0 flex-col gap-6 border-t border-border/60 pt-8"><LensSettingsFields value={current.lens} masks={maskValue} disabled={!editable} onChange={setLens} onMasks={setMaskValue}/></div>:null}
  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-control-quiet/40 p-3"><span className="mr-auto px-1 text-[13px] font-medium">Ready to install?</span><WidgetPreviewButton/><Button size="sm" variant="ghost" className="rounded-full" render={<Link href="/dashboard/share#widget-embed"/>}>Installation instructions →</Button></div>
  {settingsSaveError&&dirty?<ErrorNotice>{settingsSaveError}</ErrorNotice>:null}
  <SettingsActions parentGap={32}><p role="status" className="mr-auto text-xs text-muted-foreground">{state==="saving"?"Saving…":dirty?"Unsaved changes":"No unsaved changes"}</p><Button size="sm" variant="ghost" disabled={!dirty||busy} onClick={reset}>Discard</Button><ActionButton state={state==="saving"?"pending":state==="error"?"error":"idle"} retryLabel="Retry saving" size="sm" disabled={!dirty||busy} onClick={()=>void save()}>Save changes</ActionButton></SettingsActions>
  <SettingsSaveFeedback error={dirty?settingsSaveError:undefined}/>
 </fieldset></form>
 </SettingsPage>;
}
