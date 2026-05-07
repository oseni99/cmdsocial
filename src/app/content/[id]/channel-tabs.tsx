"use client";

import { useState } from "react";

type Tab = "edit" | "schedule" | "media" | "history";

const TABS: { key: Tab; label: string }[] = [
  { key: "edit", label: "Edit" },
  { key: "schedule", label: "Schedule" },
  { key: "media", label: "Media" },
  { key: "history", label: "History" },
];

export type ChannelTab = Tab;

export function ChannelTabBar({
  onTabChange,
  activeTab,
}: {
  onTabChange: (tab: Tab) => void;
  activeTab: Tab;
}) {
  return (
    <div className="channel-tabs" role="tablist">
      {TABS.map((tab) => (
        <button
          aria-selected={activeTab === tab.key}
          className={`channel-tab ${activeTab === tab.key ? "channel-tab--active" : ""}`}
          key={tab.key}
          onClick={() => onTabChange(tab.key)}
          role="tab"
          type="button"
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function useChannelTabs() {
  const [active, setActive] = useState<Tab>("edit");
  return { activeTab: active, setActiveTab: setActive } as const;
}
