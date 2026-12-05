"use client";

import * as React from 'react';
import {Menu,MenuTrigger,MenuPopup,MenuItem,MenuSeparator} from '@/components/ui/menu';
import {Button} from '@/components/ui/button';
import {ArchiveIcon,DotsThreeIcon,TrashIcon} from '@/components/icons';
import {useFeedback} from '@/components/feedback/feedback-provider';
import {DeleteFeedbackDialog} from '@/components/feedback/delete-feedback-dialog';
import {toastManager} from '@/components/ui/toast';
import type {FeedbackItemData} from '@/lib/feedback-data';

/**
 * Archive and delete for one request. The trigger stays quiet until the row is
 * hovered or something inside it holds focus, so the list keeps reading as a list.
 */
export function FeedbackRowMenu({item}:{item:FeedbackItemData}){
 const {archiveItem}=useFeedback();const [confirming,setConfirming]=React.useState(false);const [busy,setBusy]=React.useState(false);
 async function toggle(){
  setBusy(true);
  try{await archiveItem(item.id,!item.archived);toastManager.add({type:'success',title:item.archived?'Request restored':'Request archived'});}
  catch(error){toastManager.add({type:'error',title:item.archived?'Request wasn’t restored':'Request wasn’t archived',description:error instanceof Error?error.message:'Try again.'});}
  finally{setBusy(false);}
 }
 return <>
  <Menu><MenuTrigger render={<Button aria-label={"Actions for "+item.title} title="Request actions" variant="ghost" size="icon-sm" disabled={busy} className="size-8 shrink-0 self-center rounded-full text-muted-foreground opacity-0 transition-[opacity,color] duration-150 ease-out group-hover:opacity-100 group-focus-within:opacity-100 hover:text-foreground focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"/>}><DotsThreeIcon className="size-5"/></MenuTrigger><MenuPopup align="end"><MenuItem onClick={()=>void toggle()} disabled={busy}><ArchiveIcon/>{item.archived?'Restore':'Archive'}</MenuItem><MenuSeparator/><MenuItem variant="destructive" onClick={()=>setConfirming(true)}><TrashIcon/>Delete</MenuItem></MenuPopup></Menu>
  <DeleteFeedbackDialog item={confirming?item:null} onClose={()=>setConfirming(false)}/>
 </>;
}
