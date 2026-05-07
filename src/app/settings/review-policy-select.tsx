"use client";

import { useRef } from "react";

type ReviewPolicySelectProps = {
  action: (formData: FormData) => void;
  currentValue: string;
};

export function ReviewPolicySelect({ action, currentValue }: ReviewPolicySelectProps) {
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form action={action} ref={formRef}>
      <label className="field" style={{ maxWidth: "28rem", width: "100%" }}>
        <span className="field__label">Approval policy</span>
        <select
          className="field__input"
          defaultValue={currentValue}
          name="reviewPolicy"
          onChange={() => formRef.current?.requestSubmit()}
        >
          <option value="optional">Approval optional</option>
          <option value="required">Require approval before scheduling</option>
        </select>
      </label>
    </form>
  );
}
