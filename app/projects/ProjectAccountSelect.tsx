"use client";

import type { SelectHTMLAttributes } from "react";
import { ChoiceSelect, type ChoiceOption } from "../components/ui/ChoiceSelect";
import type { ProjectAccountOption } from "./projectHubTypes";

type ProjectAccountSelectProps = Pick<SelectHTMLAttributes<HTMLSelectElement>, "className" | "id" | "name" | "required" | "disabled" | "aria-invalid" | "aria-labelledby" | "aria-describedby"> & {
  accounts: ProjectAccountOption[];
  ariaLabel: string;
  excludeUsernames?: string[];
  onChange: (username: string) => void;
  value: string;
};

export function projectAccountLabel(account: ProjectAccountOption, accounts: ProjectAccountOption[] = []) {
  const nickname = account.displayName.trim() || account.username;
  const repeated = accounts.some(item => item.username.toLowerCase() !== account.username.toLowerCase()
    && (item.displayName.trim() || item.username).toLowerCase() === nickname.toLowerCase());
  return repeated && nickname.toLowerCase() !== account.username.toLowerCase() ? `${nickname}（${account.username}）` : nickname;
}

export function projectMemberLabel(accounts: ProjectAccountOption[], value: string) {
  const normalized = value.trim().toLowerCase();
  const account = accounts.find(item => item.username.toLowerCase() === normalized || item.displayName.trim().toLowerCase() === normalized);
  return account ? projectAccountLabel(account, accounts) : value.trim() || "未分配";
}

function selectedAccountValue(
  accounts: ProjectAccountOption[],
  value: string,
) {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return "";
  const matched = accounts.find(
    (account) =>
      account.username.toLowerCase() === normalized ||
      account.displayName.trim().toLowerCase() === normalized,
  );
  return matched?.username ?? value;
}

export function ProjectAccountSelect({
  accounts,
  value,
  onChange,
  disabled = false,
  ariaLabel,
  excludeUsernames = [],
  ...selectProps
}: ProjectAccountSelectProps) {
  const selectedValue = selectedAccountValue(accounts, value);
  const excluded = new Set(excludeUsernames.map((item) => item.toLowerCase()));
  const visibleAccounts = accounts.filter(
    (account) =>
      !excluded.has(account.username.toLowerCase()) ||
      account.username === selectedValue,
  );
  const hasSelectedAccount = visibleAccounts.some(
    (account) => account.username === selectedValue,
  );

  const options: ChoiceOption[] = [{ value: "", label: "请选择项目成员" }];
  if (selectedValue && !hasSelectedAccount) options.push({ value: selectedValue, label: `未匹配当前账号：${value}`, disabled: true });
  for (const account of visibleAccounts) options.push({ value: account.username, label: projectAccountLabel(account, accounts) });
  return <ChoiceSelect {...selectProps} aria-label={ariaLabel} disabled={disabled} onValueChange={onChange}
    placeholder="请选择项目成员" value={selectedValue} options={options} />;
}
