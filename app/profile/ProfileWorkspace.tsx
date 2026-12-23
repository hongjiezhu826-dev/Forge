"use client";

import { FeishuNotifications } from "./FeishuNotifications";
import { hasOwnerPermissions } from "../auth/roles";
import { FormEvent, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Compass, KeyRound, Save, ShieldCheck, Upload, UserRound } from "lucide-react";

import { fetchForgeJson } from "../ai/forgeApiClient";
import type { UserRole } from "../auth/singleUserAuth";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, ButtonLink } from "../components/ui/Button";
import { PersonalKnowledgeUploadForm } from "../my-knowledge/PersonalKnowledgeWorkspace";
import { InlineNotice } from "../components/ui/InlineNotice";
import { Field } from "../components/ui/Field";
import { Dialog } from "../components/ui/Dialog";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { SectionHeader } from "../components/ui/SectionHeader";
import { type ToastTone } from "../components/ui/Toast";
import { useTransientToast } from "../components/ui/useTransientToast";
import { KnowledgeStatusButton } from "../knowledge/KnowledgeStatusButton";
import type { KnowledgeItem } from "../../db/knowledgeLibrary";

const emptyPasswords = { currentPassword: "", newPassword: "", confirmPassword: "" };

type ProfileNotice = {
  text: string;
  tone: ToastTone;
};

export function ProfileWorkspace({
  username,
  role,
  initialDisplayName,
  hasAvatar,
  items,
  showKnowledge = true,
}: {
  username: string;
  role: UserRole;
  initialDisplayName: string;
  hasAvatar: boolean;
  items: KnowledgeItem[];
  showKnowledge?: boolean;
}) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [savedDisplayName, setSavedDisplayName] = useState(initialDisplayName.trim());
  const [profileMessage, setProfileMessage] = useState<ProfileNotice | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [avatarAvailable, setAvatarAvailable] = useState(hasAvatar);
  const [passwords, setPasswords] = useState(emptyPasswords);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const passwordTitle = useId();
  const passwordDescription = useId();
  const currentPasswordField = useRef<HTMLInputElement>(null);
  const passwordRequest = useRef(false);
  const [passwordMessage, setPasswordMessage] = useState<ProfileNotice | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [knowledgeMessage, setKnowledgeMessage] = useState<ProfileNotice | null>(null);
  const [knowledgeSaving, setKnowledgeSaving] = useState(false);
  useTransientToast(profileMessage?.text ?? "", profileMessage?.tone ?? "info", { key: "profile-details-message" });
  useTransientToast(passwordMessage?.tone === "success" ? passwordMessage.text : "", "success", { key: "profile-password-message" });
  useTransientToast(knowledgeMessage?.tone === "error" ? "" : knowledgeMessage?.text ?? "", knowledgeMessage?.tone ?? "info", { key: "profile-knowledge-message" });
  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextDisplayName = displayName.trim();
    if (profileSaving || !nextDisplayName || nextDisplayName === savedDisplayName) return;
    setProfileSaving(true);
    setProfileMessage(null);
    try {
      const { response, data } = await fetchForgeJson<{
        error?: string;
      }>("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: nextDisplayName }),
      });
      if (!response.ok) throw new Error(data.error || "昵称保存失败。");
      setSavedDisplayName(nextDisplayName);
      setProfileMessage({ text: "昵称已更新。", tone: "success" });
      router.refresh();
    } catch (error) {
      setProfileMessage({ text: error instanceof Error ? error.message : "昵称保存失败。", tone: "error" });
    } finally {
      setProfileSaving(false);
    }
  }

  async function uploadAvatar(file: File | null) {
    if (!file) return;
    setProfileMessage({ text: "正在核验头像文件。", tone: "info" });
    const formData = new FormData();
    formData.append("avatar", file);
    try {
      const { response, data } = await fetchForgeJson<{ error?: string }>(
        "/api/profile/avatar",
        { method: "POST", body: formData },
      );
      if (!response.ok) throw new Error(data.error || "头像上传失败。");
      setAvatarAvailable(true);
      setAvatarVersion(Date.now());
      setProfileMessage({ text: "头像已更新。", tone: "success" });
      router.refresh();
    } catch (error) {
      setProfileMessage({ text: error instanceof Error ? error.message : "头像上传失败。", tone: "error" });
    }
  }

  function closePassword() {
    if (passwordRequest.current) return;
    setPasswordOpen(false);
    setPasswords(emptyPasswords);
    setPasswordMessage(null);
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordRequest.current) return;
    if (passwords.newPassword !== passwords.confirmPassword) {
      setPasswordMessage({ text: "两次输入的新密码不一致。", tone: "error" });
      return;
    }
    passwordRequest.current = true;
    setPasswordSaving(true);
    setPasswordMessage(null);
    try {
      const { response, data } = await fetchForgeJson<{
        error?: string;
        message?: string;
      }>("/api/profile/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: passwords.currentPassword,
          newPassword: passwords.newPassword,
        }),
      });
      if (!response.ok) throw new Error(data.error || "密码修改失败。");
      setPasswordMessage({ text: data.message || "密码已更新。", tone: "success" });
      setPasswords(emptyPasswords);
      setPasswordOpen(false);
    } catch (error) {
      setPasswordMessage({ text: error instanceof Error ? error.message : "密码修改失败。", tone: "error" });
    } finally {
      passwordRequest.current = false;
      setPasswordSaving(false);
    }
  }

  const backgrounds = items.filter((item) => item.kind === "background");
  const cases = items.filter((item) => item.kind === "case");

  return (
    <div className="profile-workspace">
      <section className="profile-panel profile-identity">
        <SectionHeader
          index="01"
          title={<span className="profile-section-title"><UserRound aria-hidden="true" size={24} strokeWidth={1.8} />个人资料</span>}
        />
        <div className="profile-identity-body">
          <label className="avatar-control">
            <span className="avatar-preview">
              {avatarAvailable ? (
                // The avatar is served from a protected R2 route, so it cannot use the public image optimizer.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  alt={`${displayName}的头像`}
                  src={`/api/profile/avatar?v=${avatarVersion}`}
                />
              ) : (
                <PersonAvatar name={displayName || username} size="lg" />
              )}
            </span>
            <input
              aria-label="更换头像"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => uploadAvatar(event.target.files?.[0] ?? null)}
              type="file"
            />
            <span className="avatar-upload-trigger"><Upload aria-hidden="true" size={14} strokeWidth={1.8} />更换头像</span>
            <small className="avatar-upload-hint">JPG / PNG / WebP · 2MB 内</small>
          </label>
          <form className="profile-form" onSubmit={saveProfile}>
            <Field label="用户名">
              <input disabled value={username} />
            </Field>
            <Field label="昵称" required>
              <input
                maxLength={60}
                onChange={(event) => setDisplayName(event.target.value)}
                required
                value={displayName}
              />
            </Field>
            <ActionBar label="个人资料操作">
              <Button pressMotion actionId="profile-save-identity" disabled={!displayName.trim() || displayName.trim() === savedDisplayName} icon={<Save size={17} strokeWidth={1.8} />} loading={profileSaving} type="submit" variant="primary">
                保存个人资料
              </Button>
            </ActionBar>
          </form>
        </div>
      </section>

      <section className="profile-panel">
        <SectionHeader
          index="02"
          title={<span className="profile-section-title"><ShieldCheck aria-hidden="true" size={24} strokeWidth={1.8} />账号安全</span>}
          actions={<Button actionId="profile-open-password" icon={<KeyRound size={16} />} onClick={() => { setPasswordMessage(null); setPasswordOpen(true); }}>修改密码</Button>}
        />
        <Dialog className="forge-dialog profile-password-dialog" open={passwordOpen} onClose={closePassword}
          labelledBy={passwordTitle} describedBy={passwordDescription} initialFocusRef={currentPasswordField}
          closeOnBackdrop={false} closeOnEscape={!passwordSaving}>
          <h2 id={passwordTitle}>修改密码</h2>
          <p id={passwordDescription}>保存后，其他已登录的窗口需要重新登录。</p>
        <form className="password-form" onSubmit={changePassword}>
          <Field label="当前密码" required>
            <input
              autoComplete="current-password"
              ref={currentPasswordField}
              onChange={(event) =>
                setPasswords((current) => ({
                  ...current,
                  currentPassword: event.target.value,
                }))
              }
              required
              type="password"
              value={passwords.currentPassword}
            />
          </Field>
          <Field helper="至少 8 位" label="新密码" required>
            <input
              autoComplete="new-password"
              minLength={8}
              onChange={(event) =>
                setPasswords((current) => ({
                  ...current,
                  newPassword: event.target.value,
                }))
              }
              required
              type="password"
              value={passwords.newPassword}
            />
          </Field>
          <Field label="再次输入新密码" required>
            <input
              autoComplete="new-password"
              minLength={8}
              onChange={(event) =>
                setPasswords((current) => ({
                  ...current,
                  confirmPassword: event.target.value,
                }))
              }
              required
              type="password"
              value={passwords.confirmPassword}
            />
          </Field>
          {passwordMessage?.tone === "error" && <p className="forge-dialog-error" role="alert">{passwordMessage.text}</p>}
          <ActionBar className="forge-dialog-actions" label="账号安全操作">
            <Button disabled={passwordSaving} onClick={closePassword} variant="quiet">取消</Button>
            <Button pressMotion actionId="profile-change-password" icon={<KeyRound size={17} strokeWidth={1.8} />} loading={passwordSaving} type="submit" variant="primary">
              修改密码
            </Button>
          </ActionBar>
        </form>
        </Dialog>
      </section>

      <section className="profile-panel profile-assessment">
        <SectionHeader
          index="03"
          title={<span className="profile-section-title"><Compass aria-hidden="true" size={24} strokeWidth={1.8} />人才测评</span>}
          description="包含「潜能发挥度测评」「潜能上限与方向测评」及双测综合诊断报告。"
        />
        <ActionBar label="个人测评操作">
          <ButtonLink href="/talent-assessment" variant="secondary" icon={<Compass size={17} strokeWidth={1.8} />}>进入人才测评</ButtonLink>
        </ActionBar>
      </section>

      {role !== "visitor" && <FeishuNotifications isAdmin={hasOwnerPermissions(role)} />}

      {showKnowledge && role !== "visitor" && (
        <section className="profile-panel profile-library">
          <SectionHeader
            actions={<strong className="profile-section-count">{items.length}</strong>}
            index="05"
            title={<span className="profile-section-title"><BookOpen aria-hidden="true" size={24} strokeWidth={1.8} />我的背景库与案例库</span>}
          />
          <PersonalKnowledgeUploadForm actionId="profile-save-knowledge" saving={knowledgeSaving}
            setSaving={setKnowledgeSaving} onNotice={setKnowledgeMessage} />
          {knowledgeMessage?.tone === "error" && <InlineNotice tone="error" title="上传失败">{knowledgeMessage.text}</InlineNotice>}
          <PersonalKnowledgeGroup title="个人背景" items={backgrounds} />
          <PersonalKnowledgeGroup title="个人案例" items={cases} />
        </section>
      )}
    </div>
  );
}

function PersonalKnowledgeGroup({
  title,
  items,
}: {
  title: string;
  items: KnowledgeItem[];
}) {
  return (
    <div className="personal-library-group">
      <header>
        <h3>{title}</h3>
        <span>{items.length}</span>
      </header>
      {items.length === 0 ? (
        <p className="personal-library-empty">还没有条目。</p>
      ) : (
        <div className="personal-library-grid">
          {items.map((item) => (
            <article key={item.id}>
              <header>
                <span>{item.evidenceGrade}</span>
                <small>{item.status === "approved" ? "启用" : "暂停"}</small>
              </header>
              <h4>{item.title}</h4>
              <p>{item.summary}</p>
              <dl>
                <div>
                  <dt>怎么用</dt>
                  <dd>{item.reuse}</dd>
                </div>
                <div>
                  <dt>边界</dt>
                  <dd>{item.boundary}</dd>
                </div>
              </dl>
              <KnowledgeStatusButton
                canDelete
                id={item.id}
                status={item.status}
              />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
