import { useState, type FormEvent } from 'react';
import {
  BedDouble,
  CalendarHeart,
  Landmark,
  Plus,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import { WEEKDAY_ZH } from '../constants/labels';
import {
  addDaysISO,
  formatShortDateZh,
  getNightsCount,
  getTodayISO,
} from '../domain/bookingLogic';
import type {
  AccessControlConfig,
  BackendMode,
  RemittanceConfig,
  Room,
  RoomBlock,
  RoomInput,
  StaffUser,
} from '../types/domain';
import type { RoomBlockDraftPreset } from './RoomBlockModal';
import { RoomsManagerView } from './RoomsManagerView';
import { SmartDateInput } from './SmartDateInput';
import { TeamAccessView } from './TeamAccessView';

interface SettingsViewProps {
  mode: BackendMode;
  currentUser: StaffUser;
  rooms: Room[];
  roomBlocks: RoomBlock[];
  accessConfig: AccessControlConfig;
  specialHolidayDates: string[];
  remittanceConfig: RemittanceConfig;
  initialTab?: SettingsTab;
  onSaveRoom: (input: RoomInput, existingRoomId?: string) => Promise<void>;
  onDeleteRoom: (roomId: string) => Promise<void>;
  onCreateRoomBlock: (preset?: RoomBlockDraftPreset) => void;
  onInspectRoomBlock: (block: RoomBlock) => void;
  onUpdateAllowedEmails: (emails: string[]) => Promise<void>;
  onUpdateSpecialHolidays: (dates: string[]) => Promise<void>;
  onUpdateRemittanceConfig: (
    config: Omit<RemittanceConfig, 'updatedAt' | 'updatedByEmail'>
  ) => Promise<void>;
  onResetDemoData?: () => Promise<void>;
  onSignOut?: () => Promise<void>;
}

type SettingsTab = 'rooms' | 'holidays' | 'remittance' | 'access';

export function SettingsView({
  mode,
  currentUser,
  rooms,
  roomBlocks,
  accessConfig,
  specialHolidayDates,
  remittanceConfig,
  initialTab = 'rooms',
  onSaveRoom,
  onDeleteRoom,
  onCreateRoomBlock,
  onInspectRoomBlock,
  onUpdateAllowedEmails,
  onUpdateSpecialHolidays,
  onUpdateRemittanceConfig,
  onResetDemoData,
  onSignOut,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const todayISO = getTodayISO();
  const [rangeStart, setRangeStart] = useState<string>(todayISO);
  const [rangeEnd, setRangeEnd] = useState<string>(todayISO);
  const [busyHoliday, setBusyHoliday] = useState(false);

  /* Remittance form local draft state */
  const [bankCode, setBankCode] = useState(remittanceConfig.bankCode);
  const [bankName, setBankName] = useState(remittanceConfig.bankName);
  const [accountNumber, setAccountNumber] = useState(remittanceConfig.accountNumber);
  const [accountHolder, setAccountHolder] = useState(remittanceConfig.accountHolder);
  const [contactPhones, setContactPhones] = useState(remittanceConfig.contactPhones);
  const [extraLineNote, setExtraLineNote] = useState(remittanceConfig.extraLineNote);
  const [savingRemittance, setSavingRemittance] = useState(false);

  const handleOpenRemittanceTab = () => {
    setBankCode(remittanceConfig.bankCode);
    setBankName(remittanceConfig.bankName);
    setAccountNumber(remittanceConfig.accountNumber);
    setAccountHolder(remittanceConfig.accountHolder);
    setContactPhones(remittanceConfig.contactPhones);
    setExtraLineNote(remittanceConfig.extraLineNote);
    setActiveTab('remittance');
  };

  const handleAddHolidayRange = async () => {
    const span = getNightsCount(rangeStart, rangeEnd);
    const daysToAdd = span >= 0 ? Math.min(90, span + 1) : 1;
    const added: string[] = [];
    for (let i = 0; i < daysToAdd; i += 1) {
      added.push(addDaysISO(rangeStart, i));
    }
    try {
      setBusyHoliday(true);
      await onUpdateSpecialHolidays([...specialHolidayDates, ...added]);
    } finally {
      setBusyHoliday(false);
    }
  };

  const handleRemoveHoliday = async (dateISO: string) => {
    try {
      setBusyHoliday(true);
      await onUpdateSpecialHolidays(
        specialHolidayDates.filter((d) => d !== dateISO)
      );
    } finally {
      setBusyHoliday(false);
    }
  };

  const handleSaveRemittance = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setSavingRemittance(true);
      await onUpdateRemittanceConfig({
        bankCode,
        bankName,
        accountNumber,
        accountHolder,
        contactPhones,
        extraLineNote,
      });
    } finally {
      setSavingRemittance(false);
    }
  };

  const settingsMeta: Record<SettingsTab, { title: string; desc: string }> = {
    rooms: {
      title: '房型與房價',
      desc: '管理各館客房定價、加床費規則與維修鎖房排程。',
    },
    holidays: {
      title: '特殊假日',
      desc: '週六晚預設為假日價；將國定連假或旺季加入下方即可自動套用假日房價。',
    },
    remittance: {
      title: '匯款與通知',
      desc: '修改民宿銀行匯款帳號與 LINE 確認通知範本，全站訂房即時套用。',
    },
    access: {
      title: '團隊授權',
      desc: '管理允許登入系統的員工白名單與展示模式資料重設。',
    },
  };

  return (
    <section className="preno-page preno-sidebar-page" aria-label="系統設定">
      <div className="preno-sidebar-page-header desktop-only-flex">
        <h2 className="preno-sidebar-page-title">設定</h2>
      </div>

      <div className="preno-sidebar-shell">
        <div
          className="preno-underline-tabs preno-side-nav"
          role="tablist"
          aria-label="設定分頁"
        >
          <button
            id="tab-settings-rooms"
            type="button"
            role="tab"
            aria-selected={activeTab === 'rooms'}
            className={`preno-tab-btn preno-side-nav-btn ${activeTab === 'rooms' ? 'active' : ''}`}
            onClick={() => setActiveTab('rooms')}
          >
            <BedDouble size={15} className="mobile-only-inline" aria-hidden="true" />
            <span>房型與房價</span>
          </button>

          <button
            id="tab-settings-holidays"
            type="button"
            role="tab"
            aria-selected={activeTab === 'holidays'}
            className={`preno-tab-btn preno-side-nav-btn ${activeTab === 'holidays' ? 'active' : ''}`}
            onClick={() => setActiveTab('holidays')}
          >
            <CalendarHeart size={15} className="mobile-only-inline" aria-hidden="true" />
            <span>特殊假日</span>
            <span className="preno-tab-count tabular-nums">
              {specialHolidayDates.length}
            </span>
          </button>

          <button
            id="tab-settings-remittance"
            type="button"
            role="tab"
            aria-selected={activeTab === 'remittance'}
            className={`preno-tab-btn preno-side-nav-btn ${activeTab === 'remittance' ? 'active' : ''}`}
            onClick={handleOpenRemittanceTab}
          >
            <Landmark size={15} className="mobile-only-inline" aria-hidden="true" />
            <span>匯款與通知</span>
          </button>

          <button
            id="tab-settings-access"
            type="button"
            role="tab"
            aria-selected={activeTab === 'access'}
            className={`preno-tab-btn preno-side-nav-btn ${activeTab === 'access' ? 'active' : ''}`}
            onClick={() => setActiveTab('access')}
          >
            <ShieldCheck size={15} className="mobile-only-inline" aria-hidden="true" />
            <span>團隊授權</span>
          </button>
        </div>

        <div className="preno-page-scroll preno-settings-body preno-sidebar-main">
          <div className="preno-sidebar-content-head desktop-only-block">
            <h3 className="preno-blue-section-title">{settingsMeta[activeTab].title}</h3>
            <p className="preno-section-info-strip">{settingsMeta[activeTab].desc}</p>
          </div>
          {activeTab === 'rooms' && (
            <RoomsManagerView
              rooms={rooms}
              roomBlocks={roomBlocks}
              onSaveRoom={onSaveRoom}
              onDeleteRoom={onDeleteRoom}
              onCreateRoomBlock={onCreateRoomBlock}
              onInspectRoomBlock={onInspectRoomBlock}
            />
          )}

        {activeTab === 'holidays' && (
          <div className="preno-section-block">
            <div>
              <h2 style={{ fontSize: 16, fontWeight: 700 }}>
                自訂特殊假日／旺季計價日
              </h2>
              <p
                style={{
                  fontSize: 13.5,
                  color: 'var(--ink-secondary)',
                  marginTop: 4,
                }}
              >
                週六晚上預設為假日價（週五為平日價）。國定連假、農曆春節或旺季加入下方後，開單即自動套用假日房價。
              </p>
            </div>

            <div className="preno-holiday-adder">
              <div className="field-group" style={{ width: 170 }}>
                <span className="field-label">起始日期</span>
                <SmartDateInput
                  ariaLabel="特殊假日起始日"
                  value={rangeStart}
                  onChange={(d) => {
                    setRangeStart(d);
                    if (d > rangeEnd) setRangeEnd(d);
                  }}
                />
              </div>

              <div className="field-group" style={{ width: 170 }}>
                <span className="field-label">結束日期（單日可填同天）</span>
                <SmartDateInput
                  ariaLabel="特殊假日結束日"
                  value={rangeEnd}
                  min={rangeStart}
                  onChange={setRangeEnd}
                />
              </div>

              <button
                id="btn-add-special-holiday"
                type="button"
                className="btn btn-primary"
                disabled={busyHoliday}
                onClick={() => void handleAddHolidayRange()}
              >
                <Plus size={15} />
                加入假日標記
              </button>
            </div>

            {specialHolidayDates.length === 0 ? (
              <div
                style={{
                  fontSize: 14,
                  color: 'var(--ink-muted)',
                  padding: '8px 0',
                }}
              >
                尚未設定自訂特殊假日（目前僅週六晚上套用假日價）。
              </div>
            ) : (
              <div className="holiday-chip-list">
                {specialHolidayDates.map((dateISO) => (
                  <span key={dateISO} className="holiday-chip tabular-nums">
                    <span>{formatShortDateZh(dateISO, WEEKDAY_ZH)}</span>
                    <button
                      type="button"
                      aria-label={`移除 ${dateISO}`}
                      disabled={busyHoliday}
                      onClick={() => void handleRemoveHoliday(dateISO)}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'remittance' && (
          <div className="preno-remittance-grid">
            <form
              className="preno-section-block"
              onSubmit={(e) => void handleSaveRemittance(e)}
            >
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 700 }}>
                  民宿匯款帳號與 LINE 確認通知設定
                </h2>
                <p
                  style={{
                    fontSize: 13.5,
                    color: 'var(--ink-secondary)',
                    marginTop: 4,
                  }}
                >
                  修改後將即時套用至全站所有訂房的「一鍵複製 LINE 匯款通知」訊息內容。
                </p>
              </div>

              <div className="form-row-2">
                <div className="field-group">
                  <label htmlFor="remit-bank-code" className="field-label">
                    銀行代碼
                  </label>
                  <input
                    id="remit-bank-code"
                    type="text"
                    className="input tabular-nums"
                    value={bankCode}
                    required
                    onChange={(e) => setBankCode(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="remit-account-holder" className="field-label">
                    戶名
                  </label>
                  <input
                    id="remit-account-holder"
                    type="text"
                    className="input"
                    value={accountHolder}
                    required
                    onChange={(e) => setAccountHolder(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="remit-bank-name" className="field-label">
                  銀行與分行名稱
                </label>
                <input
                  id="remit-bank-name"
                  type="text"
                  className="input"
                  value={bankName}
                  required
                  onChange={(e) => setBankName(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="remit-account-number" className="field-label">
                  匯款帳號
                </label>
                <input
                  id="remit-account-number"
                  type="text"
                  className="input tabular-nums"
                  value={accountNumber}
                  required
                  onChange={(e) => setAccountNumber(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="remit-contact-phones" className="field-label">
                  匯款確認聯絡電話
                </label>
                <input
                  id="remit-contact-phones"
                  type="text"
                  className="input"
                  value={contactPhones}
                  required
                  onChange={(e) => setContactPhones(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="remit-extra-note" className="field-label">
                  LINE 通知結尾問候／提醒附註
                </label>
                <textarea
                  id="remit-extra-note"
                  rows={3}
                  className="textarea"
                  value={extraLineNote}
                  onChange={(e) => setExtraLineNote(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  id="btn-save-remittance"
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingRemittance}
                >
                  <Save size={15} />
                  {savingRemittance ? '儲存中…' : '儲存匯款與通知設定'}
                </button>
              </div>
            </form>

            <div className="preno-section-block">
              <h3 style={{ fontSize: 14.5, fontWeight: 700 }}>
                LINE 匯款通知即時預覽
              </h3>
              <pre className="preno-remit-preview">{`【匯款資訊】
銀行代碼：${bankCode}（${bankName}）
帳號：${accountNumber}
戶名：${accountHolder}
※ 匯款完成後請回覆帳號後四碼或來電 ${contactPhones} 確認，謝謝您！

${extraLineNote}`}</pre>
            </div>
          </div>
        )}

        {activeTab === 'access' && (
          <TeamAccessView
            mode={mode}
            currentUser={currentUser}
            accessConfig={accessConfig}
            onUpdateAllowedEmails={onUpdateAllowedEmails}
            onResetDemoData={onResetDemoData}
            onSignOut={onSignOut}
          />
        )}
        </div>
      </div>
    </section>
  );
}
