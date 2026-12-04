"use client";
import OfferApprovalWorkspace from "./offer-approval-workspace";
import type { Job } from "@/lib/policy";

export default function BoschOffersWorkspace({
  job,
  onAccessLost,
  onViewActivity,
}: {
  job: Job;
  onAccessLost: () => void;
  onViewActivity?: (offerId: string) => void;
}) {
  return (
    <OfferApprovalWorkspace
      key={job.id}
      embedded
      scopedJob={job}
      onAccessLost={onAccessLost}
      onViewActivity={onViewActivity}
    />
  );
}
