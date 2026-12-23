"use client";

import RaiseIssueModal from "@/components/support/RaiseIssueModal";
import { ReplayTourCard } from "@/components/onboarding/ReplayTourCard";

export default function AdminSupportPage() {
  return (
    <div>
      <div className="max-w-4xl mx-auto p-4 md:p-6 space-y-6">
        <ReplayTourCard />
        <RaiseIssueModal isOpen={true} isInline={true} onClose={() => {}} />
      </div>
    </div>
  );
}
