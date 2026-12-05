"use client";

import {useState} from 'react';
import {useFeedback} from './feedback-provider';
import {Dialog,DialogPopup,DialogTitle,DialogDescription,DialogFooter} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {ActionButton} from '@/components/ui/action-button';
import {ErrorNotice} from '@/components/ui/error-notice';
import {toastManager} from '@/components/ui/toast';
import type {FeedbackItemData} from '@/lib/feedback-data';

/** Deleting a request is permanent, so it takes a deliberate second press rather than one menu click. */
export function DeleteFeedbackDialog({item,onClose}:{item:FeedbackItemData|null;onClose:()=>void}){
 const {deleteItem}=useFeedback();const [error,setError]=useState('');
 async function remove(){
  if(!item)return;setError('');
  try{await deleteItem(item.id);toastManager.add({type:'success',title:'Feedback deleted'});onClose();}
  catch(e){setError(e instanceof Error?e.message:'The feedback couldn’t be deleted. Try again.');}
 }
 return <Dialog open={Boolean(item)} onOpenChange={open=>{if(!open)onClose();}}><DialogPopup className="max-w-sm"><div className="p-6"><DialogTitle>Delete this request?</DialogTitle><DialogDescription className="mt-2">This permanently deletes “{item?.title}” along with its comments, votes and captured evidence. Its public link stops working. Archive it instead if you only want it out of the way.</DialogDescription>{error&&<ErrorNotice className="mt-4">{error}</ErrorNotice>}</div><DialogFooter><Button variant="secondary" onClick={onClose}>Cancel</Button><ActionButton variant="destructive" pendingLabel="Deleting request…" retryLabel="Retry deleting" state={error?'error':'idle'} onClick={()=>void remove()}>Delete request</ActionButton></DialogFooter></DialogPopup></Dialog>;
}
