"use client";

import type { CSSProperties } from "react";
import { Toaster } from "sonner";

const toastStyle = {
  "--width": "min(360px, calc(100vw - 32px))",
  borderRadius: "12px",
  boxShadow: "0 14px 34px rgba(15, 23, 42, 0.14)",
  padding: "12px 14px",
} as CSSProperties;

export function AppToaster() {
  return (
    <Toaster
      closeButton
      duration={5000}
      mobileOffset={16}
      offset={24}
      position="bottom-right"
      richColors
      toastOptions={{
        style: toastStyle,
      }}
      visibleToasts={4}
    />
  );
}
