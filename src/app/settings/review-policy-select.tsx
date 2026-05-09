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
      <label className="settings-field">
        <span className="settings-field__label">Review workflow</span>
        <select
          className="settings-field__input"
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
