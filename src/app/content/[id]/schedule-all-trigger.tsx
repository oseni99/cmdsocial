"use client";

export function ScheduleAllTrigger({ disabled }: { disabled: boolean }) {
  return (
    <button
      className="button content-sticky-actions__primary"
      disabled={disabled}
      onClick={() => window.dispatchEvent(new CustomEvent("schedule-all-open"))}
      type="button"
    >
      Schedule all
    </button>
  );
}
