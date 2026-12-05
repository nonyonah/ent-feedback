"use client";

import * as React from "react";
import { ArrowUpIcon, ChatCircleIcon } from "@/components/icons";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { FeedbackRowMenu } from "@/components/feedback/feedback-row-menu";
import { SampleBadge } from "@/components/feedback/sample-badge";
import { StatusLabel } from "@/components/feedback/status-label";
import { TrendingBadge } from "@/components/feedback/trending-badge";
import type { FeedbackItemData } from "@/lib/feedback-data";

/**
 * One request in the list. The row carries the hover surface itself, so the
 * actions sit inside the same shape as the request instead of in a gutter of
 * their own, and the menu trigger is a square centred on the row rather than a
 * bar stretched to its height.
 */
export function FeedbackRequestRow({ item, selected, onOpen }: { item: FeedbackItemData; selected: boolean; onOpen: () => void }) {
  return (
    <li
      data-selected={selected}
      className="group flex min-h-16 min-w-0 items-center gap-1 rounded-xl pe-1 ps-2.5 transition-colors duration-150 ease-out hover:bg-control-quiet/70 has-[[aria-expanded=true]]:bg-control-quiet data-[selected=true]:bg-control-quiet lg:min-h-14"
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-label={"Open request: " + item.title}
        onClick={onOpen}
        className="flex min-h-16 min-w-0 flex-1 flex-col justify-center gap-2 rounded-[10px] py-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:min-h-14"
      >
        <span className="flex w-full items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium tracking-[-0.065px]">
            {item.isSample && <SampleBadge />}
            {item.title}
          </span>
          {item.archived && <Badge size="sm" variant="secondary">Archived</Badge>}
          <TrendingBadge id={item.id} />
          <StatusLabel status={item.status} iconOnly />
        </span>
        <span className="flex w-full items-center gap-1.5">
          <Avatar className="size-4">
            <AvatarImage src={item.avatarUrl} alt="" />
            <AvatarFallback className="text-[13px]" seed={item.author} />
          </Avatar>
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{item.author}</span>
          <span
            data-voted={item.voted}
            className={cn(
              "inline-flex h-4.5 items-center gap-0.5 rounded-md px-1 text-xs font-semibold leading-none tabular-nums",
              item.voted ? "bg-primary text-primary-foreground" : "bg-control-quiet text-muted-foreground",
            )}
          >
            <ArrowUpIcon className="size-2.5" />
            {item.votes}
          </span>
          <span aria-label={(item.commentCount ?? item.comments.length) + " comments"} className="inline-flex items-center gap-0.5 text-[13px] tabular-nums text-muted-foreground">
            <ChatCircleIcon className="size-3.5" />
            {item.commentCount ?? item.comments.length}
          </span>
          <span className="min-w-7 text-right text-[13px] text-muted-foreground">{item.createdAt}</span>
        </span>
      </button>
      <FeedbackRowMenu item={item} />
    </li>
  );
}
