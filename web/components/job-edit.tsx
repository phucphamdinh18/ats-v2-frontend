"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import {BriefcaseBusiness,Save,ShieldCheck,RefreshCw} from "lucide-react";
import {getJobEdit,updateJobEdit,type JobEditCommand,type JobEditFields,type JobOpeningEditor} from "@/lib/admin-jobs";
import {talentSupplyModels} from "@/lib/talent-supply";
import {jobExcelKeys,pickJobExcelFields,isDriveUrl,positionTypes,domains,skillClassifications,talentScarcities,targetLevels,internalMobilityChannels} from "@/lib/job-report-fields";
import {OptionList,useJobFieldOptions} from "@/lib/job-field-options";
import {ApiError} from "@/lib/supabase";
import {useLanguage} from "./language";
import styles from "./admin-workspace.module.css";
const keys: (keyof JobEditFields)[]=["status","title","business_unit","location","level","function_group","hiring_season","req_date","request_type","priority","replacement_for","headcount","section","talent_supply_model","approved_date","closed_date",...jobExcelKeys];
const statusOptions:[string,string,string][]=[["DRAFT","Bản nháp","Draft"],["OPEN","Đang tuyển","Open"],["ON_HOLD","Tạm dừng","On hold"],["CLOSED","Đã đóng","Closed"],["CANCELLED","Đã hủy","Cancelled"]];
function fields(j:JobOpeningEditor):JobEditFields {
 return {status:j.status,title:j.title,business_unit:j.business_unit??null,location:j.location??null,level:j.level??null,
 function_group:j.function_group??null,hiring_season:j.hiring_season??null,req_date:j.req_date??null,
 request_type:j.request_type??null,priority:j.priority??null,replacement_for:j.replacement_for??null,
 headcount:j.headcount??1,section:j.section??null,talent_supply_model:j.talent_supply_model??null,approved_date:j.approved_date??null,closed_date:j.closed_date??null,...pickJobExcelFields(j)};
}
export default function JobEdit({jobId,onSaved,onCancel,onAccessLost}:{jobId:string;onSaved:()=>Promise<void>;onCancel:()=>void;onAccessLost:()=>void}) {
 const {locale}=useLanguage(),en=locale==="en",tr=(vi:string,english:string)=>en?english:vi;
 const options=useJobFieldOptions();
 const [job,setJob]=useState<JobOpeningEditor|null>(null),[form,setForm]=useState<JobEditFields|null>(null),
 [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),
 [conflict,setConflict]=useState(false),[saved,setSaved]=useState(false),[pending,setPending]=useState<JobEditCommand|null>(null);
 const epoch=useRef(0),lock=useRef(false);
 const load=useCallback(async()=>{
  const ticket=++epoch.current;setLoading(true);setError("");setJob(null);setForm(null);setConflict(false);setPending(null);setSaved(false);
  try {const r=await getJobEdit(jobId);if(ticket!==epoch.current)return;setJob(r.job);setForm(fields(r.job));}
  catch(e){if(ticket!==epoch.current)return;setError(e instanceof Error?e.message:"Không tải được Job.");if(e instanceof ApiError&&e.status===401)onAccessLost();}
  finally{if(ticket===epoch.current)setLoading(false);}
 },[jobId,onAccessLost]);
 useEffect(()=>{void load();return()=>{epoch.current++;};},[load]);
 const changes:Partial<JobEditFields>={};
 if(job&&form){const original=fields(job);for(const k of keys)if(form[k]!==original[k])Object.assign(changes,{[k]:form[k]});
  // Hiring season is no longer shown; Level and function group still need a season value in the backend.
  if((changes.level!==undefined||changes.function_group!==undefined)&&form.level!=null&&form.function_group&&!form.hiring_season)changes.hiring_season="Normal Time";}
 const frozen=loading||busy||!!pending||conflict||saved;
 function set<K extends keyof JobEditFields>(key:K,value:JobEditFields[K]){setForm(f=>f?{...f,[key]:value}:f);}
 async function save(command:JobEditCommand){
  if(lock.current)return;lock.current=true;const ticket=epoch.current;setBusy(true);setPending(command);setError("");
  try{await updateJobEdit(command);if(ticket!==epoch.current)return;setPending(null);setSaved(true);
   try{await onSaved();}catch{if(ticket===epoch.current)setError(tr("Đã lưu Job nhưng danh sách chưa tải lại. Hãy tải lại trang, không gửi lại.","Job saved but the list could not refresh. Reload without resubmitting."));}
  }catch(e){if(ticket!==epoch.current)return;if(e instanceof ApiError&&e.status&&e.status<500)setPending(null);
   if(e instanceof ApiError&&e.status===409)setConflict(true);
   setError(e instanceof Error?e.message:tr("Không lưu được Job.","Could not save Job."));
   if(e instanceof ApiError&&e.status===401)onAccessLost();
  }finally{lock.current=false;if(ticket===epoch.current)setBusy(false);}
 }
 function submit(e:FormEvent){e.preventDefault();if(frozen||!job||!form||!Object.keys(changes).length||!isDriveUrl(form.sr_drive_url))return;
  void save({jobId,requestId:crypto.randomUUID(),expectedUpdatedAt:job.updated_at,changes});}
 const unset=tr("Chưa thiết lập","Not set");
 const internIntake=form?.talent_supply_model==="INTERN_INTAKE",mobility=form?.talent_supply_model==="INTERNAL_MOBILITY";
 // Guidelines 6: Intern Intake means target level Intern.
 useEffect(()=>{if(internIntake&&form&&form.target_level!=="Intern")setForm(f=>f?{...f,target_level:"Intern"}:f);},[internIntake,form]);
 return <section className={styles.root} aria-label={tr("Sửa Job","Edit Job")}>
  <header className={styles.header}><div className={styles.headingIcon}><BriefcaseBusiness size={24}/></div>
   <div><h1>{tr("Sửa Job","Edit Job")}</h1><p>{job?.title||tr("Đang tải thông tin vị trí…","Loading position details…")}</p></div>
   <span className={styles.adminBadge}><ShieldCheck size={14}/>Admin</span></header>
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  {(conflict||(!loading&&!job))&&<button disabled={busy} onClick={()=>void load()}><RefreshCw size={16}/>{tr("Tải bản mới nhất","Load latest version")}</button>}
  {pending&&<div role="status" className={styles.notice}>{tr("Chưa xác định kết quả lưu. Thử lại đúng yêu cầu cũ.","Save outcome unknown. Retry the original request.")}<button disabled={busy} onClick={()=>void save(pending)}>{tr("Thử lại yêu cầu cũ","Retry original request")}</button></div>}
  {loading&&<p role="status">{tr("Đang tải Job…","Loading Job…")}</p>}
  {job&&form&&<div className={styles.layout}><form className={styles.card} onSubmit={submit}>
   <fieldset disabled={frozen}><legend>{tr("Trạng thái","Status")}</legend><div className={styles.fields}>
    <label>{tr("Trạng thái Job","Job status")}<select aria-label={tr("Trạng thái Job","Job status")} value={form.status||job.status} onChange={e=>set("status",e.target.value)}>{statusOptions.map(([v,vi,eng])=>{const needsApproval=v==="OPEN"&&job.status==="DRAFT"&&!job.approved_date;return <option key={v} value={v} disabled={needsApproval}>{tr(vi,eng)}{needsApproval?tr(" (cần duyệt trước)"," (needs approval)"):""}</option>;})}</select>
     <small>{tr("Job nháp chỉ mở tuyển sau khi được duyệt. Job tự đóng khi đủ HC và tự mở lại nếu tăng HC.","A draft opens only after approval. The Job closes when headcount is filled and reopens if headcount is raised.")}</small></label>
    <label>{tr("Mã Job","Job code")}<input readOnly value={job.job_code||tr("Tự tạo khi mở Job","Created when the Job opens")}/></label>
   </div></fieldset>
   <fieldset disabled={frozen}><legend>{tr("Vị trí","Position")}</legend><div className={styles.fields}>
    <label className={styles.wide}>{tr("Tên vị trí","Job title")}<input required minLength={3} maxLength={180} value={form.title} onChange={e=>set("title",e.target.value)}/></label>
    <label>{tr("Phòng ban (Dept)","Department")}<input maxLength={120} list="ats-edit-dept" placeholder={tr("Chọn hoặc nhập","Choose or type")} value={form.business_unit||""} onChange={e=>set("business_unit",e.target.value||null)}/><OptionList id="ats-edit-dept" values={options.business_unit}/></label>
    <label>Section<input maxLength={120} list="ats-edit-section" placeholder={tr("Chọn hoặc nhập","Choose or type")} value={form.section||""} onChange={e=>set("section",e.target.value||null)}/><OptionList id="ats-edit-section" values={options.section}/></label>
    <label>Group<input maxLength={120} list="ats-edit-group" placeholder={tr("Chọn hoặc nhập","Choose or type")} value={form.hiring_group||""} onChange={e=>set("hiring_group",e.target.value||null)}/><OptionList id="ats-edit-group" values={options.hiring_group}/></label>
    <label>{tr("Nhóm chức năng","Function group")}<select value={form.function_group||""} onChange={e=>set("function_group",e.target.value||null)}><option value="">{unset}</option><option>Tech/Product</option><option>Non-Tech/Non-Product</option></select></label>
    <label>{tr("Địa điểm","Location")}<input maxLength={120} list="ats-edit-locations" value={form.location||""} onChange={e=>set("location",e.target.value||null)}/><OptionList id="ats-edit-locations" values={options.location}/></label>
    <label>Target level<select value={form.target_level||""} onChange={e=>set("target_level",e.target.value||null)} disabled={internIntake}>{!internIntake&&<option value="">{unset}</option>}{targetLevels.map(v=><option key={v}>{v}</option>)}</select>
     {internIntake&&<small>{tr("Intern Intake bắt buộc level Intern.","Intern Intake requires level Intern.")}</small>}</label>
    <label>Level (SLA)<select value={form.level??""} onChange={e=>set("level",e.target.value===""?null:Number(e.target.value))}><option value="">{unset}</option>{Array.from({length:16},(_,i)=>15-i).map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   </div></fieldset>
   <fieldset disabled={frozen}><legend>{tr("Yêu cầu tuyển dụng","Hiring request")}</legend><div className={styles.fields}>
    <label>{tr("Số HC","Headcount")}<input type="number" min={1} max={500} step={1} required value={form.headcount} onChange={e=>set("headcount",Math.max(1,Math.min(500,Math.trunc(Number(e.target.value)||1))))}/></label>
    <label>{tr("Mô hình nguồn","Talent supply model")}<select value={form.talent_supply_model||""} onChange={e=>set("talent_supply_model",e.target.value||null)}><option value="">{unset}</option>{talentSupplyModels.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label>Position Type<select value={form.request_type||""} onChange={e=>{set("request_type",e.target.value||null);if(e.target.value!=="REPLACEMENT")set("replacement_for",null);}}><option value="">{unset}</option>{positionTypes.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label>{tr("Ưu tiên","Priority")}<select value={form.priority||""} onChange={e=>set("priority",e.target.value||null)}><option value="">{unset}</option>{["CRITICAL","HIGH","NORMAL","LOW"].map(v=><option key={v}>{v}</option>)}</select></label>
    {form.request_type==="REPLACEMENT"&&<label className={styles.wide}>{tr("Thay thế vị trí","Replacement for")}<input required maxLength={180} value={form.replacement_for||""} onChange={e=>set("replacement_for",e.target.value||null)}/></label>}
    <label>{tr("Ngày yêu cầu","Requisition date")}<input type="date" value={form.req_date||""} onChange={e=>set("req_date",e.target.value||null)}/></label>
    <label>{tr("Ngày onboard dự kiến","Expected OB date")}<input type="date" value={form.expected_onboard_date||""} onChange={e=>set("expected_onboard_date",e.target.value||null)}/></label>
    {mobility&&<label>{tr("Kênh tuyển người mới","New Joiner channel")}<select value={form.new_joiner_channel||""} onChange={e=>set("new_joiner_channel",e.target.value||null)}><option value="">{unset}</option>{internalMobilityChannels.map(v=><option key={v}>{v}</option>)}</select>
     <small>{tr("Internal mobility: chọn Normal IJR hoặc Org re-assignment.","Internal mobility: choose Normal IJR or Org re-assignment.")}</small></label>}
   </div></fieldset>
   <fieldset disabled={frozen}><legend>{tr("Chân dung ứng viên","Candidate profile")}</legend><div className={styles.fields}>
    <label>{tr("Kinh nghiệm (năm)","YoE (years)")}<input maxLength={20} list="ats-edit-yoe" placeholder="3+" value={form.years_of_experience||""} onChange={e=>set("years_of_experience",e.target.value||null)}/><OptionList id="ats-edit-yoe" values={options.years_of_experience}/></label>
    <label>Domain<select value={form.domain||""} onChange={e=>set("domain",e.target.value||null)}><option value="">{unset}</option>{domains.map(v=><option key={v}>{v}</option>)}</select></label>
    <label className={styles.wide}>{tr("Kỹ năng (Skill name)","Skill name")}<input maxLength={180} list="ats-edit-skill" placeholder={tr("Chọn hoặc nhập","Choose or type")} value={form.skill_name||""} onChange={e=>set("skill_name",e.target.value||null)}/><OptionList id="ats-edit-skill" values={options.skill_name}/></label>
    <label>Skill classification<select value={form.skill_classification||""} onChange={e=>set("skill_classification",e.target.value||null)}><option value="">{unset}</option>{skillClassifications.map(v=><option key={v}>{v}</option>)}</select>
     <small>{tr("Để trống: tự điền theo skill đã dùng trước đó.","Leave empty: filled from earlier Jobs with this skill.")}</small></label>
    <label>{tr("Độ khan hiếm","Talent scarcity")}<select value={form.talent_scarcity||""} onChange={e=>set("talent_scarcity",e.target.value||null)}><option value="">{unset}</option>{talentScarcities.map(v=><option key={v}>{v}</option>)}</select></label>
   </div></fieldset>
   <fieldset disabled={frozen}><legend>{tr("Tài liệu","Documents")}</legend><div className={styles.fields}>
    <label className={styles.wide}>{tr("Link SR (Google Drive)","SR link (Google Drive)")}<input type="url" maxLength={500} placeholder="https://drive.google.com/…" value={form.sr_drive_url||""} onChange={e=>set("sr_drive_url",e.target.value||null)} aria-invalid={!isDriveUrl(form.sr_drive_url)}/>
     {!isDriveUrl(form.sr_drive_url)&&<small role="alert">{tr("Chỉ nhận link Google Drive (drive.google.com hoặc docs.google.com).","Only Google Drive links (drive.google.com or docs.google.com).")}</small>}</label>
    <label className={styles.wide}>{tr("Ghi chú (Remarks)","Remarks")}<textarea maxLength={1000} rows={3} value={form.remarks||""} onChange={e=>set("remarks",e.target.value||null)}/></label>
   </div></fieldset>
   <footer className={`${styles.actions} ${styles.saveActions}`}><button type="button" disabled={busy||!!pending} onClick={onCancel}>{tr("Hủy","Cancel")}</button>
    <button type="submit" className={styles.primary} disabled={frozen||!Object.keys(changes).length||!isDriveUrl(form.sr_drive_url)}><Save size={22}/>{tr("Lưu thay đổi","Save changes")}</button></footer>
  </form><aside className={styles.side}><section className={styles.card}><h3>{tr("Sửa thông tin Job","Edit Job information")}</h3><p className={styles.muted}>{tr("Hiring Manager và HRL-TA gán ở tab Nhóm & Quyền. Việc sửa không thay đổi team, hồ sơ ứng viên, lịch phỏng vấn hoặc Offer.","Hiring Manager and HRL-TA are assigned in Team & Access. Editing does not change the team, applications, interviews or Offers.")}</p><p className={styles.muted}>{tr("Số HC, Section, mô hình nguồn và chân dung được dùng cho Báo cáo tuyển dụng. Ngày duyệt và ngày đóng tự ghi theo trạng thái.","Headcount, section, supply model and profile feed the recruitment report. Approved and closed dates follow the status.")}</p></section></aside></div>}
 </section>;
}
