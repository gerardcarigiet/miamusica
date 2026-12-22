'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import { askConfirm, showToast } from '@/lib/appFeedback';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { X, KeyRound, Users, UserPlus, Trash2, CheckCircle2, AlertCircle, Shield, Link2, QrCode, Copy, Check, Settings, LogOut, Lightbulb, Coins, Upload, Plane, CreditCard, Globe, Trophy, Activity, Info } from 'lucide-react';
import QRCode from 'qrcode';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useLangStore } from '@/store/useLangStore';
import SkinSwitcher from '@/components/SkinSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';

interface FamilyUser {
  id: number;
  username: string;
  role: string;
}

interface FamilyInviteItem {
  id: number;
  token: string;
  label: string;
  role: string;
  max_uses: number;
  use_count: number;
  expires_at: string;
  status: string;
}

interface ProfileModalProps {
  isOpen: boolean;
  initialTab?: 'password' | 'family' | 'invites';
  onClose: () => void;
  onOpenSuggestions?: () => void;
  onOpenWrapped?: () => void;
  onOpenHealth?: () => void;
  onOpenCoinDrop?: () => void;
  onOpenUpload?: () => void;
  onOpenBilling?: () => void;
  onOpenIntro?: () => void;
}

export default function ProfileModal({ isOpen, initialTab = 'password', onClose, onOpenSuggestions, onOpenWrapped, onOpenHealth, onOpenCoinDrop, onOpenUpload, onOpenBilling, onOpenIntro }: ProfileModalProps) {
  useEscapeClose(isOpen, onClose);
  const { user, logout } = useAuthStore();
  const lang = useLangStore((s) => s.lang);
  const langLabel = lang === 'fr' ? 'Langue' : lang === 'it' ? 'Lingua' : lang === 'rm' ? 'Lungatg' : 'Sprache';
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<'password' | 'family' | 'invites'>(initialTab);

  useEffect(() => {
    if (isOpen) setTab(initialTab);
  }, [isOpen, initialTab]);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  // Admin family management state
  const [familyUsers, setFamilyUsers] = useState<FamilyUser[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newUserPass, setNewUserPass] = useState('');
  const [newUserRole, setNewUserRole] = useState<'family' | 'admin'>('family');
  const [adminMsg, setAdminMsg] = useState('');
  const [adminErr, setAdminErr] = useState('');

  // Invites & Instance settings state
  const [invites, setInvites] = useState<FamilyInviteItem[]>([]);
  const [inviteLabel, setInviteLabel] = useState('Familienmitglied');
  const [inviteMaxUses, setInviteMaxUses] = useState(1);
  const [inviteDays, setInviteDays] = useState(7);
  const [activeQrUrl, setActiveQrUrl] = useState<string>('');
  const [activeQrDataUrl, setActiveQrDataUrl] = useState<string>('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [instanceName, setInstanceName] = useState('MiaMusica');
  const [settingsMsg, setSettingsMsg] = useState('');

  useEffect(() => {
    setMounted(true);
  }, []);

  const isAdmin = user?.role === 'admin';

  const loadFamilyUsers = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await axios.get('/api/auth/users', { withCredentials: true });
      setFamilyUsers(res.data || []);
    } catch {
      // ignore
    }
  }, [isAdmin]);

  const loadInvitesAndSettings = useCallback(async () => {
    try {
      const invRes = await axios.get('/api/auth/invites', { withCredentials: true });
      setInvites(invRes.data || []);
      if (isAdmin) {
        const setRes = await axios.get('/api/auth/settings', { withCredentials: true });
        if (setRes.data?.instance_name) {
          setInstanceName(setRes.data.instance_name);
        }
      }
    } catch {
      // ignore
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isOpen && tab === 'family' && isAdmin) {
      loadFamilyUsers();
    }
    if (isOpen && tab === 'invites') {
      loadInvitesAndSettings();
    }
  }, [isOpen, tab, isAdmin, loadFamilyUsers, loadInvitesAndSettings]);

  const buildInviteUrl = (token: string) => {
    if (typeof window === 'undefined') return `/invite?token=${token}`;
    return `${window.location.origin}/invite?token=${token}`;
  };

  const showQrForInvite = async (token: string) => {
    const url = buildInviteUrl(token);
    setActiveQrUrl(url);
    try {
      const dataUrl = await QRCode.toDataURL(url, { width: 220, margin: 2 });
      setActiveQrDataUrl(dataUrl);
    } catch {
      setActiveQrDataUrl('');
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsMsg('');
    try {
      const res = await axios.post(
        '/api/auth/invites',
        { label: inviteLabel, role: 'family', max_uses: inviteMaxUses, expires_in_days: inviteDays },
        { withCredentials: true }
      );
      await loadInvitesAndSettings();
      if (res.data?.token) {
        await showQrForInvite(res.data.token);
      }
      showToast('Einladungslink erstellt.', 'success');
    } catch (err: any) {
      showToast(err?.response?.data?.detail || 'Einladungslink konnte nicht erstellt werden.', 'error');
    }
  };

  const handleRevokeInvite = async (id: number) => {
    try {
      await axios.delete(`/api/auth/invites/${id}`, { withCredentials: true });
      loadInvitesAndSettings();
      showToast('Einladung widerrufen.', 'info');
    } catch (err: any) {
      showToast(err?.response?.data?.detail || 'Einladung konnte nicht widerrufen werden.', 'error');
    }
  };

  const handleCopyInvite = async (inv: FamilyInviteItem) => {
    const url = buildInviteUrl(inv.token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      showToast('Kopieren fehlgeschlagen — bitte den QR-Code nutzen oder Link manuell kopieren.', 'error');
    }
  };

  const handleSaveInstanceName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsMsg('');
    try {
      await axios.patch(
        '/api/auth/settings',
        { instance_name: instanceName },
        { withCredentials: true }
      );
      setSettingsMsg('Servername gespeichert!');
    } catch {
      setSettingsMsg('Fehler beim Speichern.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwSaving(true);
    setPwMsg('');
    setPwErr('');
    try {
      const res = await axios.post(
        '/api/auth/change-password',
        { current_password: currentPassword, new_password: newPassword },
        { withCredentials: true }
      );
      setPwMsg(res.data?.message || 'Passwort geändert!');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err: any) {
      setPwErr(err.response?.data?.detail || 'Passwort konnte nicht geändert werden.');
    } finally {
      setPwSaving(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminMsg('');
    setAdminErr('');
    try {
      await axios.post(
        '/api/auth/users',
        { username: newUsername, password: newUserPass, role: newUserRole },
        { withCredentials: true }
      );
      setAdminMsg(`Account „${newUsername}“ erstellt!`);
      setNewUsername('');
      setNewUserPass('');
      loadFamilyUsers();
    } catch (err: any) {
      setAdminErr(err.response?.data?.detail || 'Fehler beim Erstellen.');
    }
  };

  const handleDeleteUser = async (u: FamilyUser) => {
    if (!(await askConfirm(`Familien-Account „${u.username}“ wirklich löschen?`, { title: 'Account löschen', confirmLabel: 'Löschen' }))) return;
    setAdminMsg('');
    setAdminErr('');
    try {
      await axios.delete(`/api/auth/users/${u.id}`, { withCredentials: true });
      loadFamilyUsers();
    } catch (err: any) {
      setAdminErr(err.response?.data?.detail || 'Konnte Account nicht löschen.');
    }
  };

  if (!isOpen || !mounted || !user) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[215] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl font-mono"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col bg-[#0e071b]/95 border border-pink-500/40 rounded-3xl shadow-[0_0_35px_rgba(255,0,127,0.28)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-pink-500/30 bg-gradient-to-r from-pink-950/50 via-purple-950/40 to-cyan-950/40 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-pink-600 to-cyan-500 flex items-center justify-center text-white font-black uppercase">
              {user.username.slice(0, 1)}
            </div>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-cyan-200">
                Profil · {user.username}
              </h2>
              <p className="text-[10px] text-slate-400 uppercase">{user.role}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Profil schliessen"
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Language Selector (always reachable in Profile) */}
        <div className="px-5 py-2.5 border-b border-slate-800/80 bg-slate-950/50 flex items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
            <Globe className="w-3.5 h-3.5 text-cyan-300" />
            <span>{langLabel}</span>
          </div>
          <LanguageSwitcher />
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 px-5 pt-3 pb-2 border-b border-slate-800/80 flex-shrink-0">
          <button
            onClick={() => setTab('password')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
              tab === 'password'
                ? 'bg-pink-600/30 border border-pink-400/50 text-pink-200'
                : 'bg-slate-900 border border-slate-800 text-slate-400'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Passwort ändern</span>
          </button>
          <button
            onClick={() => setTab('invites')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
              tab === 'invites'
                ? 'bg-amber-600/30 border border-amber-400/50 text-amber-200'
                : 'bg-slate-900 border border-slate-800 text-slate-400'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Einladungen</span>
          </button>
          {isAdmin && (
            <button
              onClick={() => setTab('family')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                tab === 'family'
                  ? 'bg-cyan-600/30 border border-cyan-400/50 text-cyan-200'
                  : 'bg-slate-900 border border-slate-800 text-slate-400'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Familie</span>
            </button>
          )}
        </div>

        <div className="p-5 space-y-4 flex-1 overflow-y-auto">
          {tab === 'password' && (
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Aktuelles Passwort</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Neues Passwort (mind. 8 Zeichen)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  minLength={8}
                  required
                />
              </div>
              <button
                type="submit"
                disabled={pwSaving}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white text-xs font-bold transition disabled:opacity-50"
              >
                {pwSaving ? 'Speichere...' : 'Passwort aktualisieren'}
              </button>
              {pwMsg && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-700 text-emerald-300 text-xs">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                  <span>{pwMsg}</span>
                </div>
              )}
              {pwErr && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-950/50 border border-rose-700 text-rose-300 text-xs">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{pwErr}</span>
                </div>
              )}
            </form>
          )}

          {tab === 'family' && isAdmin && (
            <div className="space-y-4">
              <div className="divide-y divide-slate-800 bg-slate-950/70 border border-slate-800 rounded-2xl overflow-hidden max-h-48 overflow-y-auto">
                {familyUsers.map((u) => (
                  <div key={u.id} className="px-3.5 py-2 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-100">{u.username}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-800 text-[10px] text-cyan-300 uppercase">
                        {u.role}
                      </span>
                    </div>
                    {u.id !== user.id ? (
                      <button
                        onClick={() => handleDeleteUser(u)}
                        className="p-1 text-slate-500 hover:text-rose-400 transition"
                        title="Account löschen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <Shield className="w-3.5 h-3.5 text-amber-400" />
                    )}
                  </div>
                ))}
              </div>

              <form onSubmit={handleCreateUser} className="space-y-2.5 pt-2 border-t border-slate-800">
                <p className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5" /> Neues Familienmitglied anlegen
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Name"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                    required
                  />
                  <input
                    type="password"
                    placeholder="Passwort (mind. 8)"
                    value={newUserPass}
                    onChange={(e) => setNewUserPass(e.target.value)}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                    minLength={8}
                    required
                  />
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as 'family' | 'admin')}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value="family">Familie</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition"
                >
                  Account erstellen
                </button>
              </form>

              {adminMsg && <p className="text-xs text-emerald-300">{adminMsg}</p>}
              {adminErr && <p className="text-xs text-rose-300">{adminErr}</p>}
            </div>
          )}

          {tab === 'invites' && (
            <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
              {/* Server / Family Name (Admin only) */}
              {isAdmin && (
                <form onSubmit={handleSaveInstanceName} className="space-y-2 pb-3 border-b border-slate-800">
                  <p className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <Settings className="w-3.5 h-3.5 text-amber-300" /> Familien- / Servername
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={instanceName}
                      onChange={(e) => setInstanceName(e.target.value)}
                      placeholder="z. B. Familie Muster"
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                      required
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition"
                    >
                      Speichern
                    </button>
                  </div>
                  {settingsMsg && <p className="text-[11px] text-emerald-300">{settingsMsg}</p>}
                </form>
              )}

              {/* Create Invite */}
              <form onSubmit={handleCreateInvite} className="space-y-2.5">
                <p className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" /> Einladungslink & QR-Code erstellen
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={inviteLabel}
                    onChange={(e) => setInviteLabel(e.target.value)}
                    placeholder="z. B. Mama"
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                    required
                  />
                  <select
                    value={inviteMaxUses}
                    onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value={1}>1 Person</option>
                    <option value={5}>Bis 5 Personen</option>
                    <option value={10}>Bis 10 Personen</option>
                  </select>
                  <select
                    value={inviteDays}
                    onChange={(e) => setInviteDays(Number(e.target.value))}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value={1}>1 Tag gültig</option>
                    <option value={7}>7 Tage gültig</option>
                    <option value={30}>30 Tage gültig</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-pink-600 hover:from-cyan-500 hover:to-pink-500 text-white text-xs font-bold transition"
                >
                  Neuen Einladungslink erzeugen
                </button>
              </form>

              {/* Local QR Code Preview */}
              {activeQrDataUrl && (
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-cyan-500/40 flex flex-col items-center gap-2 text-center">
                  <img
                    src={activeQrDataUrl}
                    alt="Einladungs-QR-Code"
                    className="w-40 h-40 rounded-xl bg-white p-1"
                  />
                  <p className="text-[10px] text-slate-400 break-all select-all">{activeQrUrl}</p>
                </div>
              )}

              {/* Active Invites List */}
              {invites.length > 0 && (
                <div className="divide-y divide-slate-800 bg-slate-950/70 border border-slate-800 rounded-2xl overflow-hidden">
                  {invites.map((inv) => (
                    <div key={inv.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-100 truncate">{inv.label}</p>
                        <p className="text-[10px] text-slate-400">
                          {inv.use_count}/{inv.max_uses} genutzt ·{' '}
                          <span className={inv.status === 'active' ? 'text-emerald-400' : 'text-slate-500'}>
                            {inv.status === 'active' ? 'Aktiv' : inv.status === 'used' ? 'Eingelöst' : 'Abgelaufen'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {inv.status === 'active' && (
                          <>
                            <button
                              type="button"
                              onClick={() => showQrForInvite(inv.token)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 transition"
                              title="QR-Code anzeigen"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyInvite(inv)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
                              title="Link kopieren"
                            >
                              {copiedId === inv.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv.id)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 transition"
                          title="Einladung widerrufen"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Design Skin (Desktop & Mobile) + Mobile Quick Controls */}
        <div className="px-5 py-3 border-t border-white/10 bg-[#0b0616]/90 flex flex-wrap items-center justify-between gap-2">
          <SkinSwitcher compact />
          <div className="flex md:hidden items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                useNavStore.getState().setFlightMode(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-white hover:bg-white/15 text-xs font-sans font-semibold transition"
              title="Reduce to the Max — 14h-Flug Offline-Modus"
            >
              <Plane className="w-3.5 h-3.5 text-cyan-300" />
              <span>Flug-Modus</span>
            </button>
            {onOpenUpload && (
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 text-xs font-sans font-semibold transition"
              >
                <Upload className="w-3.5 h-3.5 text-amber-300" />
                <span>Upload</span>
              </button>
            )}
            {onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 text-xs font-sans font-semibold transition"
              >
                <CreditCard className="w-3.5 h-3.5 text-emerald-300" />
                <span>Abo &amp; Speicher</span>
              </button>
            )}
          </div>
        </div>

        {/* Footer with Wrapped, Plan/Billing, Health, Feature Suggestions & Sign Out */}
        <div className="px-5 py-3 border-t border-slate-800/80 bg-[#0a0514]/80 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenWrapped && (
              <button
                type="button"
                onClick={onOpenWrapped}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 text-xs font-mono font-bold transition"
                title="Dein persönlicher MiaMusica Jahresrückblick"
              >
                <Trophy className="w-3.5 h-3.5 text-amber-300" />
                <span>Wrapped</span>
              </button>
            )}
            {onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25 text-xs font-mono font-bold transition"
                title="Abo, Plan & Familienspeicher verwalten"
              >
                <CreditCard className="w-3.5 h-3.5 text-emerald-300" />
                <span>Abo</span>
              </button>
            )}
            {onOpenHealth && (
              <button
                type="button"
                onClick={onOpenHealth}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25 text-xs font-mono font-bold transition"
                title="Mediathek-Gesundheit prüfen"
              >
                <Activity className="w-3.5 h-3.5 text-emerald-300" />
                <span>Gesundheit</span>
              </button>
            )}
            {onOpenCoinDrop && (
              <button
                type="button"
                onClick={onOpenCoinDrop}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 text-xs font-mono font-bold transition"
                title="Münze fotografieren & in die 1956 Chrome Jukebox einwerfen"
              >
                <Coins className="w-3.5 h-3.5 text-amber-300" />
                <span>🪙 Münze</span>
              </button>
            )}
            {onOpenSuggestions && (
              <button
                type="button"
                onClick={onOpenSuggestions}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/15 text-slate-200 hover:bg-white/10 text-xs font-mono font-bold transition"
              >
                <Lightbulb className="w-3.5 h-3.5 text-amber-300" />
                <span>Idee</span>
              </button>
            )}
            {onOpenIntro && (
              <button
                type="button"
                onClick={onOpenIntro}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/25 text-xs font-mono font-bold transition"
                title="3-Schritt-Kurzanleitung öffnen"
              >
                <Info className="w-3.5 h-3.5 text-cyan-300" />
                <span>Kurzanleitung</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              logout();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25 text-xs font-mono font-bold transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Abmelden</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
