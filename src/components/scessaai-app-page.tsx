"use client";

import AppOpeningFlow from "@/components/app-opening-flow";
import ChatWorkspace from "@/components/chat-workspace";

export default function ScessaAIAppPage() {
  return (
    <AppOpeningFlow>
      {({ onWorkspaceReady }) => (
        <ChatWorkspace onWorkspaceReady={onWorkspaceReady} />
      )}
    </AppOpeningFlow>
  );
}