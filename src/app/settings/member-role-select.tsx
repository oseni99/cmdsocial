"use client";

import { useRef } from "react";

type MemberRoleSelectProps = {
  action: (formData: FormData) => void;
  membershipId: number;
  currentRole: string;
};

export function MemberRoleSelect({ action, membershipId, currentRole }: MemberRoleSelectProps) {
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form action={action} ref={formRef}>
      <input name="membershipId" type="hidden" value={membershipId} />
      <select
        className="settings-field__input"
        defaultValue={currentRole}
        name="role"
        onChange={() => formRef.current?.requestSubmit()}
      >
        <option value="owner">Admin</option>
        <option value="member">Member</option>
        <option value="viewer">Viewer</option>
      </select>
    </form>
  );
}
