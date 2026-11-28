(() => {
  const CONTENT = window.LEVEL_UP_CONTENT;
  const HOMEWORK = window.LEVEL_UP_HOMEWORK;
  const VISUAL_TEACHING = window.LEVEL_UP_VISUAL_TEACHING;
  const REVIEW_ENGINE = window.LEVEL_UP_REVIEW_ENGINE;
  const TRACK_A_ENGINE = window.LEVEL_UP_TRACK_A_ENGINE;
  const TRACK_A_DIAGNOSTIC = window.LEVEL_UP_TRACK_A_DIAGNOSTIC;
  const TRACK_A_REMEDIATION = window.LEVEL_UP_TRACK_A_REMEDIATION;
  const TRACK_A_VERIFICATION = window.LEVEL_UP_TRACK_A_VERIFICATION;
  const TRACK_A_MASTERY_STATE = window.LEVEL_UP_TRACK_A_MASTERY_STATE;
  const TRACK_A_MASTERY = window.LEVEL_UP_TRACK_A_MASTERY;
  const STATE_INTEGRITY = window.LEVEL_UP_STATE_INTEGRITY;
  const STORAGE_DURABILITY = window.LEVEL_UP_STORAGE_DURABILITY;
  const LOCAL_DURABLE_FILE = window.LEVEL_UP_LOCAL_DURABLE_FILE;
  const SHARED_PERSISTENCE = window.LEVEL_UP_SHARED_PERSISTENCE;
  const SCHOOL_PLAN = window.LEVEL_UP_SCHOOL_PLAN;
  const STUDY_TRACKING = window.LEVEL_UP_STUDY_TRACKING;
  const SCIENCE_CURRICULUM = window.LEVEL_UP_SCIENCE_CURRICULUM;
  const SCIENCE_GAP = window.LEVEL_UP_SCIENCE_GAP_DIAGNOSTIC;
  const PSAT_BRIDGE = window.LEVEL_UP_PSAT_BRIDGE;
  const RUNTIME_GATE = window.LEVEL_UP_RUNTIME_GATE;
  const DB_NAME = "MichaelLevelUpLab";
  const DB_VERSION = 1;
  const STORE = "state";
  const STATE_KEY = "michael";
  const PROBE_KEY = "__healthcheck";
  const LOCAL_DURABLE_HANDLE_KEY = "__local_durable_backup_handle";
  const BACKUP_KEY = "MLUL_BACKUP_V1";
  const ASSISTANCE_LEVELS = Object.freeze(["INDEPENDENT","CLARIFIED","HINTED","GUIDED","TAUGHT","PARENT_ASSISTED"]);
  const ACCESS_CONDITIONS = Object.freeze(["SELF_READ_SILENT","SELF_READ_ALOUD","SYSTEM_READ_ALOUD","ADULT_READ_ALOUD"]);
  // Patch N: pilot runtime is enabled only through the audited Home Screen + PERSISTENT storage gate.
  const RUNTIME_ENABLED = true;
  let dbHandle = null;
  let state = null;
  let current = null;
  let currentTrackA = null;
  let saveHealthy = false;
  let backupMirrorHealthy = true;
  let lastDurableState = null;
  let lastDurableRevision = 0;
  let redundancyComparison = "UNVERIFIED";
  let storageRecoveryIssue = null;
  let firstRunDecisionRequired = false;
  let persistenceStatus = {state:"UNKNOWN_OR_UNSUPPORTED",supported:false,canRequest:false,checked:false,error:null};
  let localDurableHandle = null;
  let localDurableStatus = {state:"UNSUPPORTED",configured:false,permission:null,fileName:null,fileRevision:null,error:null};
  let sharedStore = null;
  let sharedPersistenceStatus = {state:"DISABLED",configured:false,error:null};
  let lastRemoteRevision = 0;
  let writeSequence = Promise.resolve();
  let draftSaveTimer = null;

  const freshState = () => ({
    schemaVersion:2,
    stateRevision:null,
    learnerRecordOrigin:{type:"NEW",decidedAt:new Date().toISOString(),priorRecordOffered:false},
    restoredFrom:null,
    student:CONTENT.student,
    activeTrack:"B",
    lessonState:{},
    trackASkillState:{},
    trackAActiveSession:null,
    trackAMasterySchedule:[],
    scienceGapSessions:[],
    scienceGapActiveSession:null,
    scienceGapActiveRetention:null,
    scienceGapRetention:[],
    evidence:[],
    sessions:[],
    reviewSchedule:[],
    studyQuests:{},
    studySessions:[],
    schoolExposures:[],
    schoolHomework:HOMEWORK?.empty()||{resources:{},tasks:[],days:{},games:[],codeDraft:""},
    schoolFacts:[
      {id:"grade.science",subject:"Physical Science",value:"47",status:"CONFIRMED",source:"parent gradebook report"},
      {id:"grade.math",subject:"Math",value:"80",status:"CONFIRMED",source:"parent gradebook report"}
    ],
    settings:{readAloud:true,extraProcessing:true,parentTypesVerbatim:true},
    backup:{lastExportAttemptedAt:null,pendingAfterLesson:false},
    activeSession:null,
    updatedAt:new Date().toISOString()
  });

  function openDB(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open(DB_NAME,DB_VERSION);
      req.onupgradeneeded=()=>{
        const db=req.result;
        if(!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess=()=>{dbHandle=req.result;resolve(dbHandle)};
      req.onerror=()=>reject(req.error);
    });
  }

  function idbGet(key = STATE_KEY){
    return new Promise((resolve,reject)=>{
      const tx=dbHandle.transaction(STORE,"readonly");
      const req=tx.objectStore(STORE).get(key);
      req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);
    });
  }

  function idbPut(value, key = STATE_KEY){
    return new Promise((resolve,reject)=>{
      const tx=dbHandle.transaction(STORE,"readwrite");
      const req=tx.objectStore(STORE).put(value,key);
      tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);req.onerror=()=>reject(req.error);
    });
  }

  function idbDelete(key){
    return new Promise((resolve,reject)=>{
      const tx=dbHandle.transaction(STORE,"readwrite");
      const req=tx.objectStore(STORE).delete(key);
      tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);req.onerror=()=>reject(req.error);
    });
  }

  function isValidLearnerState(value){
    if(!STATE_INTEGRITY)return false;
    try{STATE_INTEGRITY.validateCurrentState(value);return true}catch(_){return false}
  }

  function prepareLoadedStateSafe(value,source){
    if(!STATE_INTEGRITY||!value)return null;
    try{return STATE_INTEGRITY.prepareLoadedState(value,{source,now:new Date().toISOString()})}catch(_){return null}
  }

  function readLocalBackupRaw(){
    try{const raw=localStorage.getItem(BACKUP_KEY);return raw?JSON.parse(raw):null}catch(_){return null}
  }

  function readLocalBackup(){return prepareLoadedStateSafe(readLocalBackupRaw(),"MIRROR")}

  function mirrorWriteAndReadback(snapshot){
    try{
      localStorage.setItem(BACKUP_KEY,JSON.stringify(snapshot));
      const raw=localStorage.getItem(BACKUP_KEY);if(!raw)return false;
      const readback=JSON.parse(raw);
      return readback?.stateRevision===snapshot.stateRevision && JSON.stringify(readback)===JSON.stringify(snapshot);
    }catch(err){console.warn("Local backup mirror failed",err);return false}
  }

  function rebindLiveStateReferences(){
    if(current?.session && state?.activeSession && current.session.id===state.activeSession.id) current.session=state.activeSession;
    if(currentTrackA?.session && state?.trackAActiveSession && currentTrackA.session.id===state.trackAActiveSession.id) currentTrackA.session=state.trackAActiveSession;
  }

  function sameOriginRedundancyDegraded(){return !backupMirrorHealthy || ["MIRROR_AHEAD","MIRROR_STALE"].includes(redundancyComparison)}
  function redundancyOverrideAcknowledged(){return !!state?.backup?.redundancyOverrideAcknowledgedAt}
  function evidenceSessionAllowed(){
    if(!sameOriginRedundancyDegraded()||redundancyOverrideAcknowledged())return true;
    alert("Same-origin redundancy is degraded. Open Backup to repair it or explicitly acknowledge degraded redundancy before collecting learner evidence.");
    return false;
  }

  function runtimeGateStatus(){
    const standalone=STORAGE_DURABILITY?STORAGE_DURABILITY.isStandaloneEnvironment(window):false;
    if(!RUNTIME_GATE)return {allowed:false,reason:"BUILD_LOCKED"};
    return RUNTIME_GATE.evaluate({
      buildEnabled:RUNTIME_ENABLED,
      standalone,
      persistenceState:persistenceStatus?.state||"UNKNOWN_OR_UNSUPPORTED",
      localDurableState:localDurableStatus?.state||"UNSUPPORTED",
      sharedBackendState:sharedPersistenceStatus?.state||"DISABLED"
    });
  }
  function studentRuntimeAllowed(){return !!runtimeGateStatus().allowed}
  function runtimeBlockMessage(){const result=runtimeGateStatus();return RUNTIME_GATE?RUNTIME_GATE.message(result):"Student runtime gate is unavailable."}
  function blockStudentRuntime(){alert(runtimeBlockMessage());return false}

  async function save(reason="update"){
    if(!state)return false;
    state.updatedAt=new Date().toISOString();
    const candidate=JSON.parse(JSON.stringify(state));
    const task=writeSequence.catch(()=>{}).then(async()=>{
      const previousRevision=lastDurableRevision;
      const revision=STATE_INTEGRITY.nextRevision(lastDurableRevision);
      candidate.schemaVersion=STATE_INTEGRITY.SUPPORTED_SCHEMA_VERSION;
      candidate.stateRevision=revision;

      if(sharedPersistenceStatus?.state==="READY" && sharedStore){
        const remote=await sharedStore.save(CONTENT.student.id,candidate,{expectedRevision:lastRemoteRevision});
        if(!remote?.ok)throw new Error(`Shared backend save failed: ${remote?.error||"unknown error"}`);
        lastRemoteRevision=revision;
        try{
          await idbPut(candidate,STATE_KEY);
        }catch(localErr){
          lastDurableRevision=revision;
          lastDurableState=JSON.parse(JSON.stringify(candidate));
          state=JSON.parse(JSON.stringify(candidate));
          saveHealthy=false;
          throw Object.assign(new Error(`Shared backend saved revision ${revision}, but local cache failed: ${localErr?.message||localErr}`),{sharedSaved:true});
        }
        const backupOk=mirrorWriteAndReadback(candidate);
        return {backupOk,revision,snapshot:JSON.parse(JSON.stringify(candidate)),shared:true};
      }

      await idbPut(candidate,STATE_KEY);
      const backupOk=mirrorWriteAndReadback(candidate);

      if(localDurableStatus?.state==="READY" && localDurableHandle && LOCAL_DURABLE_FILE){
        const fileWrite=await LOCAL_DURABLE_FILE.writeSnapshot(
          localDurableHandle,
          candidate,
          {expectedRevision:previousRevision}
        );
        return {
          backupOk,
          revision,
          snapshot:JSON.parse(JSON.stringify(candidate)),
          shared:false,
          localDurable:true,
          localFileOk:!!fileWrite?.ok,
          localFileState:fileWrite?.state||"ERROR",
          localFileError:fileWrite?.error||null
        };
      }

      return {backupOk,revision,snapshot:JSON.parse(JSON.stringify(candidate)),shared:false,localDurable:false};
    });
    writeSequence=task;
    try{
      const result=await task;
      lastDurableRevision=result.revision;
      if(state)state.stateRevision=result.revision;
      lastDurableState=JSON.parse(JSON.stringify(result.snapshot));
      backupMirrorHealthy=result.backupOk;
      redundancyComparison=result.backupOk?"IN_SYNC":"MIRROR_STALE";

      if(result.localDurable && !result.localFileOk){
        localDurableStatus={
          ...localDurableStatus,
          state:result.localFileState||"ERROR",
          configured:true,
          error:result.localFileError||"Local laptop backup write failed."
        };
        saveHealthy=false;
        renderSaveStatus();
        alert("The learner state saved inside Level-Up, but the local laptop backup file did not save cleanly. Student work is stopped until the Backup screen repairs the local file.");
        return false;
      }

      if(result.localDurable){
        localDurableStatus={...localDurableStatus,state:"READY",configured:true,fileRevision:result.revision,error:null};
      }

      saveHealthy=true;renderSaveStatus();
      return true;
    }catch(err){
      if(err?.sharedSaved){
        renderSaveStatus();
        alert("The learner state reached the shared backend, but this device could not refresh its local cache. Do not continue on this device until Level-Up is reloaded and storage is healthy.");
        console.error(reason,err);
        return false;
      }
      if(lastDurableState){state=JSON.parse(JSON.stringify(lastDurableState));rebindLiveStateReferences()}
      saveHealthy=false;renderSaveStatus();
      alert("Saving failed. This change was rolled back to the last durable learner state. Do not continue until persistence is working.");
      console.error(reason,err);
      return false;
    }
  }

  async function persistenceHealthCheck(){
    try{
      const probe={ok:true,t:new Date().toISOString()};
      await idbPut(probe,PROBE_KEY);
      const got=await idbGet(PROBE_KEY);
      // The probe never touches STATE_KEY. A crash at any point cannot replace Michael's record.
      try{await idbDelete(PROBE_KEY)}catch(_){/* stale probe is harmless */}
      saveHealthy=!!(got && got.ok);
      return saveHealthy;
    }catch(e){saveHealthy=false;return false}
  }

  function normalizeStateShape(value){
    if(!value || typeof value!=="object")return value;
    if(!value.backup || typeof value.backup!=="object") value.backup={lastExportAttemptedAt:null,pendingAfterLesson:false};
    if(value.backup.lastExportAttemptedAt==null && value.backup.lastExportedAt) value.backup.lastExportAttemptedAt=value.backup.lastExportedAt;
    delete value.backup.lastExportedAt;
    if(!Array.isArray(value.sessions)) value.sessions=[];
    if(!Array.isArray(value.reviewSchedule)) value.reviewSchedule=[];
    if(!value.studyQuests || typeof value.studyQuests!=="object" || Array.isArray(value.studyQuests)) value.studyQuests={};
    if(!Array.isArray(value.studySessions)) value.studySessions=[];
    if(!Array.isArray(value.schoolExposures)) value.schoolExposures=[];
    if(!value.trackASkillState || typeof value.trackASkillState!=="object") value.trackASkillState={};
    if(!Object.prototype.hasOwnProperty.call(value,"trackAActiveSession")) value.trackAActiveSession=null;
    if(!Array.isArray(value.trackAMasterySchedule)) value.trackAMasterySchedule=[];
    if(!Array.isArray(value.scienceGapSessions)) value.scienceGapSessions=[];
    if(!Object.prototype.hasOwnProperty.call(value,"scienceGapActiveSession")) value.scienceGapActiveSession=null;
    if(!Object.prototype.hasOwnProperty.call(value,"scienceGapActiveRetention")) value.scienceGapActiveRetention=null;
    if(!Array.isArray(value.scienceGapRetention)) value.scienceGapRetention=[];
    if(!value.settings || typeof value.settings!=="object") value.settings={readAloud:true,extraProcessing:true,parentTypesVerbatim:true};
    HOMEWORK?.normalize(value);
    return value;
  }

  function validAccessCondition(value){return STATE_INTEGRITY?STATE_INTEGRITY.validAccessCondition(value):(ACCESS_CONDITIONS.includes(value)?value:null)}

  function assistanceLevelForSession(session){
    if(!session)return "INDEPENDENT";
    if(ASSISTANCE_LEVELS.includes(session.assistance_level_override))return session.assistance_level_override;
    if(session.phase==="TEACH")return "TAUGHT";
    if(session.phase==="CHECK_AFTER_TEACH")return session.instructionDelivered?"TAUGHT":"INDEPENDENT";
    if(session.phase==="RETRIEVAL" || session.phase==="CHECK_ONLY")return "INDEPENDENT";
    return session.instructionDelivered?"TAUGHT":"INDEPENDENT";
  }

  function accessOptions(selected=null){
    const labels={SELF_READ_SILENT:"Self-read silently",SELF_READ_ALOUD:"Michael read aloud",SYSTEM_READ_ALOUD:"System read aloud",ADULT_READ_ALOUD:"Adult read aloud"};
    return `<option value="" ${selected?"":"selected"}>Not recorded</option>`+ACCESS_CONDITIONS.map(v=>`<option value="${v}" ${v===selected?"selected":""}>${labels[v]}</option>`).join("");
  }

  function markAccessObserved(selector){
    if(selector) selector.dataset.accessConditionSource=validAccessCondition(selector.value)?"OBSERVED":"UNRECORDED";
  }

  function accessSourceFor(selector, value){
    return value && selector?.dataset?.accessConditionSource==="OBSERVED" ? "OBSERVED" : "UNRECORDED";
  }


  function upsertSessionRecord(session){
    if(!session || !Array.isArray(state.sessions))return;
    const copy=JSON.parse(JSON.stringify(session));
    const index=state.sessions.findIndex(x=>x.id===session.id);
    if(index>=0)state.sessions[index]=copy;else state.sessions.push(copy);
  }

  function recoverableSession(){
    const session=state?.activeSession;
    return !!(session && ["ACTIVE","PAUSED","INTERRUPTED_PRESERVED"].includes(session.status) && lessonById(session.lessonId));
  }

  function captureDraftFromUI(){
    if(!current || !current.session)return null;
    const session=current.session;
    const draft={phase:session.phase,itemIndex:session.itemIndex,savedAt:now()};
    if(session.phase==="TEACH"){
      const teachAccess=document.getElementById("teachAccess");
      draft.sayBack=document.getElementById("sayBack")?.value??"";
      const academic=document.getElementById("academicResponse");if(academic)draft.academicResponse=academic.value;
      const explanation=document.getElementById("academicExplanation"),activity=window.LEVEL_UP_ACADEMIC_ACTIVITIES?.config(current.lesson,session);
      if(explanation&&activity){const raw=explanation.value.slice(0,2000);draft.academicExplanation=raw;draft.academicExplanationActivityId=activity.id;session.academicExplanations={...(session.academicExplanations||{}),[activity.id]:{rawResponse:raw,activityId:activity.id,assistance_level:"GUIDED",requires_review:true,masteryEvidence:false}};}

      const code=document.getElementById("teachingCode");
      if(code){draft.teachingCode=code.value;draft.teachIndex=session.teachIndex||0;}
      draft.access_condition=validAccessCondition(teachAccess?.value??session.teach_access_condition);
      draft.access_condition_source=teachAccess?accessSourceFor(teachAccess,draft.access_condition):(session.teach_access_condition_source||"UNRECORDED");
    }else if(session.phase==="LESSON_PLACEMENT"){
      draft.freeAnswer=document.getElementById("freeAnswer")?.value??"";
      draft.selfReportNoHelp=document.getElementById("selfReportNoHelp")?.checked===true;
    }else if(session.phase==="CHECK_AFTER_TEACH" || session.phase==="CHECK_ONLY" || session.phase==="RETRIEVAL"){
      const free=document.getElementById("freeAnswer");
      const selected=document.querySelector("input[name=answer]:checked");
      const confidence=document.querySelector("input[name=confidence]:checked");
      const access=document.getElementById("itemAccessCondition");
      draft.selfReportNoHelp=document.getElementById("selfReportNoHelp")?.checked===true;
      draft.freeAnswer=free?.value??"";
      draft.choiceValue=selected?.value??null;
      draft.confidence=confidence?.value??null;
      draft.access_condition=validAccessCondition(access?.value??session.questionAccess?.[session.itemIndex]?.access_condition);
      draft.access_condition_source=access?accessSourceFor(access,draft.access_condition):(session.questionAccess?.[session.itemIndex]?.access_condition_source||"UNRECORDED");
      const assistance=document.getElementById("itemAssistanceLevel");
      draft.assistance_level=ASSISTANCE_LEVELS.includes(assistance?.value)?assistance.value:null;
    }
    session.draft=draft;
    state.activeSession=session;
    upsertSessionRecord(session);
    return draft;
  }

  function restoreDraftToUI(){
    if(!current?.session?.draft)return;
    const d=current.session.draft;
    if(d.phase!==current.session.phase || d.itemIndex!==current.session.itemIndex)return;
    if(current.session.phase==="TEACH"){
      const academic=document.getElementById("academicResponse");if(academic&&typeof d.academicResponse==="string")academic.value=d.academicResponse;
      const explanation=document.getElementById("academicExplanation"),activity=window.LEVEL_UP_ACADEMIC_ACTIVITIES?.config(current.lesson,current.session);
      if(explanation&&activity&&d.academicExplanationActivityId===activity.id&&typeof d.academicExplanation==="string")explanation.value=d.academicExplanation;

      const sayBack=document.getElementById("sayBack");if(sayBack)sayBack.value=d.sayBack??"";
      const code=document.getElementById("teachingCode");if(code&&d.teachIndex===(current.session.teachIndex||0)&&typeof d.teachingCode==="string")code.value=d.teachingCode;
      const access=document.getElementById("teachAccess");if(access){access.value=d.access_condition??"";access.dataset.accessConditionSource=d.access_condition_source||"UNRECORDED"}
    }else{
      const self=document.getElementById("selfReportNoHelp");if(self)self.checked=d.selfReportNoHelp===true;
      const free=document.getElementById("freeAnswer");if(free)free.value=d.freeAnswer??"";
      if(d.choiceValue!=null){const radio=document.querySelector(`input[name=answer][value="${d.choiceValue}"]`);if(radio)radio.checked=true}
      if(d.confidence){const confidence=document.querySelector(`input[name=confidence][value="${d.confidence}"]`);if(confidence)confidence.checked=true}
      const access=document.getElementById("itemAccessCondition");if(access){access.value=d.access_condition??"";access.dataset.accessConditionSource=d.access_condition_source||"UNRECORDED"}
      const assistance=document.getElementById("itemAssistanceLevel");if(assistance&&d.assistance_level)assistance.value=d.assistance_level;
    }
  }

  function bindDraftAutosave(){
    if(!current)return;
    const selectors=["#academicExplanation","#academicResponse","#selfReportNoHelp","#teachingCode","#sayBack","#teachAccess","#freeAnswer","#itemAccessCondition","#itemAssistanceLevel","input[name=answer]","input[name=confidence]"];
    document.querySelectorAll(selectors.join(",")).forEach(el=>{
      const isTyping=el.tagName==="INPUT" && el.type==="text" || el.tagName==="TEXTAREA";
      const event=isTyping?"input":"change";
      el.addEventListener(event,()=>{
        if(isTyping)queueDraftSave("draft autosave");
        else{clearTimeout(draftSaveTimer);captureDraftFromUI();void save("draft autosave")}
      });
    });
  }

  function queueDraftSave(reason="draft autosave"){
    if(!current)return;
    clearTimeout(draftSaveTimer);
    captureDraftFromUI();
    draftSaveTimer=setTimeout(async()=>{if(current){captureDraftFromUI();await save(reason)}},500);
  }

  async function manualSave(){
    if(current)captureDraftFromUI();
    const ok=await save("manual save");
    if(ok){const el=document.getElementById("saveStatus");if(el)el.innerHTML="<span class='statusdot'></span>Saved now"}
    return ok;
  }

  async function saveAndExit(){
    if(!current){await manualSave();location.hash="dashboard";return}
    clearTimeout(draftSaveTimer);
    captureDraftFromUI();
    current.session.status="PAUSED";
    current.session.pausedAt=now();
    state.activeSession=current.session;
    upsertSessionRecord(current.session);
    if(!await save("save and exit"))return;
    speechSynthesis?.cancel?.();
    current=null;
    location.hash="dashboard";
    render();
  }

  async function resumeInterruptedSession(){
    if(!studentRuntimeAllowed()){blockStudentRuntime();return}
    const session=state.activeSession;
    if(!recoverableSession()){alert("There is no preserved session to resume.");return}
    const baseLesson=lessonById(session.lessonId);
    const lesson=baseLesson?{...baseLesson,checks:session.questionSnapshot||window.LEVEL_UP_REPAIR?.legacyChecks?.[baseLesson.id]||baseLesson.checks}:baseLesson;
    if(scienceTeachesFirst(session.lessonId) && session.phase?.startsWith("LESSON_PLACEMENT")){
      session.phase="TEACH";
      session.instructionDelivered=true;
      session.teachIndex=0;
      session.draft=null;
    }
    if(session.lessonId==="SCI.MOTION.NEWTON_2"&&session.phase==="TEACH"&&!session.secondLawConceptTeaching){
      session.teachIndex=0;
      session.questionSnapshot=JSON.parse(JSON.stringify(baseLesson.checks));
      lesson.checks=session.questionSnapshot;
      session.secondLawConceptTeaching=true;
    }
    session.status="ACTIVE";
    session.resumedAt=now();
    state.activeSession=session;
    upsertSessionRecord(session);
    if(!await save("resume session"))return;
    if(session.mode==="REVIEW" || session.reviewId){
      const review=reviewById(session.reviewId);if(!review||!REVIEW_ENGINE){alert("The preserved review cannot be reconstructed safely.");current=null;return}
      const reviewItems=buildReviewItems(review,session);current={lesson,session,review,reviewItems};renderReviewQuestion();
    }else{
      current={lesson,session};if(session.phase==="TEACH")renderLessonTeach();else if(session.phase?.startsWith("LESSON_PLACEMENT"))renderSciencePlacement();else renderQuestion();
    }
  }

  async function endPreservedSession(){
    const session=state.activeSession;
    if(!recoverableSession())return;
    session.status="ENDED_PRESERVED";
    session.endedAt=now();
    upsertSessionRecord(session);
    state.activeSession=null;
    if(!await save("end preserved session"))return;
    current=null;render();
  }

  function recoveryNotice(){
    if(current || !recoverableSession())return "";
    const session=state.activeSession;const lesson=lessonById(session.lessonId);
    return `<div class="notice" style="border-color:#0369a1;background:#082f49;color:#bae6fd"><strong>Session preserved.</strong> ${escapeHTML(lesson?.title||session.lessonId)} stopped before completion. Nothing was deleted. ${session.draft?.savedAt?`Last draft save: ${fmt(session.draft.savedAt)}.`:""}<div class="row" style="margin-top:10px"><button class="btn primary" ${studentRuntimeAllowed()?"":"disabled"} onclick="window.MLUL.resumeInterruptedSession()">Resume session</button><button class="btn" onclick="window.MLUL.endPreservedSession()">End session, keep evidence</button></div></div>`;
  }

  function renderSaveStatus(){
    const el=document.getElementById("saveStatus");
    if(!el)return;
    const good=saveHealthy&&!sameOriginRedundancyDegraded();
    el.className="badge "+(good?"good":"warn");
    if(!saveHealthy)el.innerHTML="<span class='statusdot bad'></span>Primary persistence problem";
    else if(sameOriginRedundancyDegraded())el.innerHTML="<span class='statusdot bad'></span>Primary saved · mirror degraded";
    else el.innerHTML="<span class='statusdot'></span>Primary + mirror synced";
  }

  function escapeHTML(s){return String(s??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[m]))}
  function normalize(s){return String(s).trim().toLowerCase().replace(/[^a-z0-9.+-]/g,"")}
  function numericFromResponse(value){const m=String(value??"").replace(/,/g,"").match(/[-+]?\d*\.?\d+/);return m?Number(m[0]):null}
  // Reads the learner's final numeric answer. Typographic minus signs count as negative, the value after the last "=" is used
  // when work is shown, and an equivalent fraction (6/3, -6/-3) counts. A response with several unrelated numbers is not guessed at.
  function finalNumericAnswer(value){
    let s=String(value??"").replace(/[−–—﹣－]/g,"-").replace(/,/g,"").trim();
    if(s.includes("="))s=s.slice(s.lastIndexOf("=")+1);
    const num="[-+]?(?:\\d+\\.?\\d*|\\.\\d+)";
    const frac=s.match(new RegExp("^\\s*\\(?("+num+")\\)?\\s*/\\s*\\(?("+num+")\\)?(?![\\d.])"));
    if(frac){const d=Number(frac[2]);if(d!==0)return Number(frac[1])/d;return null}
    const all=s.match(new RegExp(num,"g"))||[];
    return all.length===1?Number(all[0]):null;
  }
  function answersMatch(raw,expected){
    if(/^[-+]?\d*\.?\d+$/.test(String(expected).trim())){
      const expectedNum=Number(String(expected).trim());
      const rawNum=finalNumericAnswer(raw);return rawNum!==null && Math.abs(rawNum-expectedNum)<1e-9;
    }
    return normalize(raw)===normalize(expected);
  }
  function evidenceSessionContext(){return currentTrackA?.session||current?.session||state?.trackAActiveSession||state?.activeSession||null}
  function pushEvidenceOnce(ev,sessionOverride=null){
    const found=state.evidence.find(x=>x.id===ev.id);if(found)return found;
    const session=sessionOverride||evidenceSessionContext();
    if(session&&STATE_INTEGRITY)STATE_INTEGRITY.linkEvidenceToSession(ev,session,state.evidence);
    if(STATE_INTEGRITY)STATE_INTEGRITY.annotateWriteProvenance(ev,sameOriginRedundancyDegraded());
    state.evidence.push(ev);return ev
  }
  function pushSessionResponseOnce(session,ev){const found=session.responses.find(x=>x.id===ev.id);if(found)return found;session.responses.push(ev);return ev}
  function now(){return new Date().toISOString()}
  function fmt(iso){return new Date(iso).toLocaleString()}
  function learnerFileToken(){
    const raw=String(CONTENT?.student?.name||CONTENT?.student?.id||"Learner").trim()||"Learner";
    return raw.replace(/[^a-z0-9_-]+/gi,"-").replace(/^-+|-+$/g,"")||"Learner";
  }
  function allLessons(){return [...CONTENT.science,...CONTENT.math,...(CONTENT.ela||[]),...(CONTENT.coding||[]),...(CONTENT.practice||[])]}
  function lessonById(id){return allLessons().find(x=>x.id===id)}
  function lessonStatus(id){return state.lessonState[id]||{status:"NOT_STARTED",score:null,attempts:0}}
  function isReady(lesson){return !lesson.prereq || lessonStatus(lesson.prereq).status==="COMPLETED"}
  function trackBProgressFromScore(score){if(score===100)return"CHECK_STRONG";if(score>=67)return"CHECK_PARTIAL";return"CHECK_NEEDS_RETEACH"}

  function getRoute(){return (location.hash||"#dashboard").slice(1)}

  function speechControl(action){
    if(!("speechSynthesis" in window)){alert("Read-aloud is not supported in this browser. Try Microsoft Edge or Chrome.");return false;}
    if(["pause","resume","cancel"].includes(action))window.speechSynthesis[action]();
    const status=document.getElementById("pageAudioStatus");
    if(status)status.textContent={pause:"Reading paused",resume:"Reading resumed",cancel:"Reading stopped"}[action]||"";
    return true;
  }
  let narrationRate=.9;
  function setNarrationRate(value){const n=Number(value);if([.7,.9,1,1.15].includes(n)){narrationRate=n;speechControl("cancel");}}
  function speak(text){
    if(!speechControl("cancel"))return;
    const plain=(window.LEVEL_UP_REPAIR?.spokenText(text)||String(text)).replaceAll("ΔT","delta T").replaceAll("×"," times ").replaceAll("÷"," divided by ").replaceAll("="," equals ").replaceAll("Ω"," ohms ").replaceAll("²"," squared ");
    const chunks=window.LEVEL_UP_REPAIR?.speechChunks(plain)||[plain];
    chunks.forEach((chunk,i)=>{
      const u=new SpeechSynthesisUtterance(chunk);u.rate=narrationRate;u.lang="en-US";
      if(i===chunks.length-1)u.onend=()=>{const status=document.getElementById("pageAudioStatus");if(status)status.textContent="Finished reading";};
      speechSynthesis.speak(u);
    });
    const status=document.getElementById("pageAudioStatus");if(status)status.textContent="Reading aloud";
  }
  function pageReadingControls(){
    const instructionsOnly=getRoute()==="science-gap"&&(state?.scienceGapActiveSession?.status==="ACTIVE"||state?.scienceGapActiveRetention);
    return `<div class="page-reading" role="region" aria-label="Read aloud controls"><button class="btn primary" onclick="window.MLUL.readCurrentPage()">🔊 ${instructionsOnly?"Read instructions":"Read this page"}</button><button class="btn" onclick="window.MLUL.speechControl('pause')">Pause</button><button class="btn" onclick="window.MLUL.speechControl('resume')">Resume</button><button class="btn" onclick="window.MLUL.speechControl('cancel')">Stop</button><label class="audio-speed">Speed <select aria-label="Reading speed" onchange="window.MLUL.setNarrationRate(this.value)">${[[.7,"Slower"],[.9,"Steady"],[1,"Normal"],[1.15,"Faster"]].map(([v,t])=>`<option value="${v}" ${v===narrationRate?"selected":""}>${t}</option>`).join("")}</select></label><span id="pageAudioStatus" class="small" role="status" aria-live="polite"></span>${instructionsOnly?'<p class="small">This controlled check uses silent question reading. Audio reads directions only.</p>':''}</div>`;
  }
  function readCurrentPage(){
    if(!("speechSynthesis" in window)){alert("Read-aloud is not supported in this browser. Try Microsoft Edge or Chrome.");return;}
    // A silent-reading diagnostic cannot covertly become an audio-access item.
    if(getRoute()==="science-gap"&&(state?.scienceGapActiveSession?.status==="ACTIVE"||state?.scienceGapActiveRetention)){
      speak("Read the question and choices silently. Choose your answer, then select Submit. Take the time you need. This button reads directions only during this controlled check.");return;
    }
    if(current?.session.phase==="LESSON_PLACEMENT"){
      current.session.placement.readAloudItems=[...new Set([...(current.session.placement.readAloudItems||[]),current.session.placement.attempts.length])];
      speak(current.session.placement.prompts[current.session.placement.attempts.length][0]);return;
    }
    if(current?.session.phase==="TEACH"&&(document.getElementById("studentLesson")||document.getElementById("teachAccess")))return readTeach();
    if(current&&(document.getElementById("studentLesson")||document.getElementById("itemAccessCondition")))return current.session.mode==="REVIEW"?readReviewQuestion():readQuestion();
    if(currentTrackA){
      if(document.getElementById("trackAAccess"))return readTrackAQuestion();
      if(document.getElementById("trackARepairTeachAccess"))return readTrackARepairTeach();
      if(document.getElementById("repairAccess"))return readTrackARepairQuestion();
      if(document.getElementById("verifyAccess"))return readTrackAVerificationQuestion();
      if(document.getElementById("masteryAccess"))return readTrackAMasteryQuestion();
    }
    const page=document.getElementById("learningPage");
    speak(page?.innerText||"Open a lesson or page to hear its directions.");
  }

  function shell(body){
    if(window.LEVEL_UP_REPAIR?.studentRoute(getRoute())){
      const blocked=!studentRuntimeAllowed()||!saveHealthy;
      return `<div class="shell student-shell"><header class="student-brand">LEVEL-UP LAB</header><nav class="nav student-nav">${navBtn("dashboard","Today")}${navBtn("track-b","Science")}${navBtn("track-b-math","Math")}${navBtn("track-b-ela","ELA")}${navBtn("track-b-coding","Coding")}${navBtn("student-help","Help")}</nav>${pageReadingControls()}${blocked?'<p class="student-stop" role="alert">Your progress cannot be saved safely yet. Ask an adult to open Help before starting.</p>':""}${recoverableSession()&&!current?'<div class="resume-mission"><button class="btn primary" onclick="window.MLUL.resumeInterruptedSession()">Continue my saved mission</button><button class="btn" onclick="window.MLUL.endPreservedSession()">End this attempt; keep my work</button><button class="btn" onclick="location.hash=\'student-help\'">Get help</button></div>':""}<main id="learningPage">${body}</main><footer>One idea. One step. Your pace.</footer></div>`;
    }
    return `<div class="shell">
      <div class="top">
        <div class="brand"><h1>Michael Level-Up Lab</h1><p>Permanent system foundation · Track B live first</p></div>
        <div class="badges"><button class="btn" onclick="window.MLUL.manualSave()">Save</button><span id="saveStatus" class="badge"></span><span class="badge warn">Track B = PRIOR_INSTRUCTION</span></div>
      </div>
      ${pageReadingControls()}
      <div class="notice"><strong>Evidence rule:</strong> Track B teaches Michael now. Every taught skill is permanently labeled <strong>PRIOR_INSTRUCTION</strong>. Raw responses and support conditions are stored separately from interpretation. Track A controlled diagnostics will never treat these skills as a clean cold baseline.</div>
      ${studentRuntimeAllowed()?`<div class="notice" style="border-color:#15803d;background:#052e16;color:#bbf7d0"><strong>AUDITED PILOT READY.</strong> Student sessions are enabled in this installed Home Screen environment with persistent storage.</div>`:`<div class="notice" style="border-color:#b91c1c;background:#450a0a;color:#fecaca"><strong>PILOT ENVIRONMENT LOCK.</strong> ${escapeHTML(runtimeBlockMessage())}</div>`}
      ${recoveryNotice()}
      ${state?.backup?.pendingAfterLesson?`<div class="notice" style="border-color:#b45309;background:#451a03;color:#fde68a"><strong>Portable backup still pending.</strong> A lesson completed and the browser cannot confirm that an exported file was actually saved. ${state.backup.lastExportAttemptedAt?`An export was attempted ${fmt(state.backup.lastExportAttemptedAt)}, but the browser cannot confirm the file was actually saved.`:`No export attempt is recorded for this lesson yet.`}</div>`:""}
      <div class="nav">
        ${navBtn("dashboard","Dashboard")}${navBtn("science-homework","Daily Tasks")}${navBtn("track-b-coding","Coding")}${navBtn("school-plan","School Plan")}${navBtn("psat-bridge","PSAT + Skills")}${navBtn("track-b","Track B")}${navBtn("track-b-math","Math")}${navBtn("track-b-ela","ELA")}${navBtn("science-gap","Science Gap")}${navBtn("parent","Parent View")}${navBtn("evidence","Evidence")}${navBtn("reviews","Review Queue")}${navBtn("track-a","Track A")}${navBtn("backup","Backup")}
      </div><main id="learningPage">${body}</main><footer>Michael Level-Up Lab · v1 foundation</footer></div>`
  }
  function navBtn(route,label){return `<button class="${getRoute()===route?"active":""}" onclick="location.hash='${route}'">${label}</button>`}

  function dashboard(){
    if(window.LEVEL_UP_REPAIR)return shell(window.LEVEL_UP_REPAIR.today(state));
    const completed=allLessons().filter(l=>lessonStatus(l.id).status==="COMPLETED").length;
    const total=allLessons().length;
    const pct=Math.round(completed/total*100);
    const due=state.reviewSchedule.filter(r=>!r.completed && new Date(r.dueAt)<=new Date()).length;
    return shell(`<div class="grid">
      <div class="card c8"><h2>Michael's Level-Up Home</h2><p class="muted">Your school learning plans are ready: motion and forces in Science, MakeCode in Coding, linear functions in Math, and reading and writing for The Wanderings of Odysseus in ELA. Choose a subject and start with one teaching block.</p><div class="progress"><div style="width:${pct}%"></div></div><p class="small muted">${completed} of ${total} current Track B lessons completed.</p><div class="row"><button class="btn primary" onclick="location.hash='track-b'">Science</button><button class="btn" onclick="location.hash='track-b-math'">Math</button><button class="btn" onclick="location.hash='track-b-ela'">ELA</button><button class="btn" onclick="location.hash='parent'">Open Parent View</button></div></div>
      <div class="card c4"><div class="kpi"><div class="t">Evidence records</div><div class="n">${state.evidence.length}</div></div><div class="spacer"></div><div class="kpi"><div class="t">Reviews due</div><div class="n">${due}</div></div></div>
      <div class="card c6"><h3>Track B · build under audit</h3><p><strong>Immediate teaching + school recovery</strong></p><p class="small muted">Science, Math, and ELA use the same saved teaching cycle. Read-aloud, short blocks, verbal explanation, and automatic evidence capture are built in.</p><button class="btn primary" onclick="location.hash='track-b'">Open Track B</button></div>
      <div class="card c6"><h3>Track A · protected baseline</h3><p><strong>Controlled diagnostics + mastery engine</strong></p><p class="small muted">Track A remains separate. Any Track B-taught skill enters formal evidence with PRIOR_INSTRUCTION attached.</p><button class="btn" onclick="location.hash='track-a'">See Track A rules</button></div>
      <div class="card c12"><h3>ELA · The Wanderings of Odysseus</h3><p>Learn the vocabulary, annotate with purpose, explain character choices and xenia, and write with real textual evidence.</p><button class="btn primary" onclick="location.hash='track-b-ela'">Open ELA learning plan</button><p class="small muted">Earlier Where the Mountain Meets the Moon practice remains in School Plan.</p></div>
      <div class="card c12"><h3>School Success focus</h3><div class="row"><span class="pill info">Science · Motion & Forces</span><span class="pill info">Math · Linear functions</span><span class="pill info">ELA · Odysseus</span></div><p class="small muted" style="margin-bottom:0">School Success and Core Growth remain separate lanes inside the same learner record.</p></div>
    </div>`)
  }

  function schoolQuestAccess(){
    if(!studentRuntimeAllowed())return {allowed:false,message:runtimeBlockMessage()};
    if(!saveHealthy)return {allowed:false,message:"Level-Up cannot verify learner persistence on this device yet."};
    return {allowed:true,message:null};
  }

  function getSchoolQuestProgress(questId){
    const record=state?.studyQuests?.[questId];
    return record?.progress?JSON.parse(JSON.stringify(record.progress)):null;
  }

  function ensureSchoolQuestRecord(questId,contentVersion,progress){
    const current=state.studyQuests?.[questId]||{};
    state.studyQuests=state.studyQuests||{};
    state.studyQuests[questId]={
      ...current,
      questId,
      contentVersion:contentVersion??current.contentVersion??1,
      gameSchemaVersion:Number(progress?.version)||current.gameSchemaVersion||null,
      progress:progress?JSON.parse(JSON.stringify(progress)):(current.progress||null),
      updatedAt:now()
    };
    return state.studyQuests[questId];
  }

  function activeSchoolQuestSession(questId,worldId=null){
    if(STUDY_TRACKING)return STUDY_TRACKING.activeSession(state.studySessions||[],questId,worldId);
    return (state.studySessions||[]).slice().reverse().find(x=>x?.questId===questId&&x.status==="ACTIVE"&&(worldId==null||x.worldId===worldId))||null;
  }

  function schoolQuestStudyContext(questId){
    if(STUDY_TRACKING)return STUDY_TRACKING.context(state.studySessions||[],questId);
    const session=activeSchoolQuestSession(questId);
    if(!session)return null;
    const item=(session.items||[]).find(x=>x.itemId===session.activeItemId)||null;
    return item?{sessionId:session.id,worldId:session.worldId,itemId:item.itemId,startedAt:item.startedAt}:null;
  }

  function upsertSchoolExposure(meta,createdAt){
    state.schoolExposures=state.schoolExposures||[];
    const full={...meta,learnerId:CONTENT.student.id,supportLane:"SCHOOL_SUCCESS"};
    if(STUDY_TRACKING)return STUDY_TRACKING.ensureExposure(state.schoolExposures,full,createdAt);
    const id=`sq_exp:${meta.questId}:${meta.itemId}`;
    const existing=state.schoolExposures.find(x=>x.id===id);
    if(existing)return existing;
    const record={id,...full,instruction_exposure_status:"PRIOR_INSTRUCTION",evidenceClass:null,diagnosticEvidence:false,firstExposedAt:createdAt,timestampPrecision:"EXACT",provenance:"LIVE_GAME"};
    state.schoolExposures.push(record);return record;
  }

  function ensureSchoolQuestStudySession(meta,createdAt){
    state.studySessions=state.studySessions||[];
    const full={...meta,learnerId:CONTENT.student.id,supportLane:"SCHOOL_SUCCESS"};
    if(STUDY_TRACKING)return STUDY_TRACKING.ensureSession(state.studySessions,full,createdAt);
    let session=activeSchoolQuestSession(meta.questId,meta.worldId);
    if(session)return session;
    session={id:`sq_study_${Date.now()}_${String(meta.worldId||"world").replace(/[^A-Z0-9_-]/gi,"_")}`,learnerId:CONTENT.student.id,questId:meta.questId,contentVersion:meta.contentVersion??1,subject:meta.subject||"Language Arts",supportLane:"SCHOOL_SUCCESS",worldId:meta.worldId||null,startedAt:createdAt,completedAt:null,status:"ACTIVE",items:[],activeItemId:null,source:"SCHOOL_QUEST",diagnosticEvidence:false};
    state.studySessions.push(session);return session;
  }

  function ensureSchoolQuestStudyItem(session,meta,createdAt){
    if(STUDY_TRACKING)return STUDY_TRACKING.ensureItem(session,meta,createdAt);
    session.items=session.items||[];
    let item=session.items.find(x=>x.itemId===meta.itemId);
    if(!item){
      item={itemId:meta.itemId,targetId:meta.targetId||meta.itemId,label:meta.label||null,promptType:meta.promptType||null,startedAt:createdAt,firstResponseAt:null,firstResponseMs:null,completedAt:null,totalResponseMs:null,attemptCount:0,firstAnswerCorrect:null,answersTried:[],readAloudCount:0,hintCount:0,selfReported:false,completed:false,legacyReconstructed:false};
      session.items.push(item);
    }
    session.activeItemId=meta.itemId;return item;
  }

  async function saveSchoolQuestProgress({questId,contentVersion,progress,reason="School Quest progress"}={}){
    const access=schoolQuestAccess();
    if(!access.allowed){alert(access.message);return false}
    if(!questId || !progress || typeof progress!=="object")return false;
    ensureSchoolQuestRecord(questId,contentVersion,progress);
    return await save(reason);
  }

  async function beginSchoolQuestItems({questId,contentVersion,subject="Language Arts",worldId,items=[],progress,reason="School Quest present item"}={}){
    const access=schoolQuestAccess();
    if(!access.allowed){alert(access.message);return false}
    if(!evidenceSessionAllowed())return false;
    if(!questId||!worldId||!Array.isArray(items)||!items.length||!progress)return false;
    const createdAt=now();
    ensureSchoolQuestRecord(questId,contentVersion,progress);
    const baseMeta={questId,contentVersion,subject,worldId,learnerId:CONTENT.student.id,supportLane:"SCHOOL_SUCCESS"};
    if(STUDY_TRACKING){
      STUDY_TRACKING.presentItems({studySessions:state.studySessions,schoolExposures:state.schoolExposures},baseMeta,items,createdAt);
    }else{
      const session=ensureSchoolQuestStudySession(baseMeta,createdAt);
      for(const meta of items){
        if(!meta?.itemId)continue;
        const full={...baseMeta,...meta};
        upsertSchoolExposure(full,createdAt);
        ensureSchoolQuestStudyItem(session,full,createdAt);
      }
      session.activeItemId=items[0]?.itemId||session.activeItemId;
    }
    return await save(reason);
  }

  async function recordSchoolQuestAttempt({questId,contentVersion,worldId,itemId,response=null,isCorrect=null,selfReported=false,progress,reason="School Quest response"}={}){
    const access=schoolQuestAccess();
    if(!access.allowed){alert(access.message);return false}
    if(!evidenceSessionAllowed())return false;
    const session=activeSchoolQuestSession(questId,worldId);
    const item=session?.items?.find(x=>x.itemId===itemId);
    if(!session||!item||!progress)return false;
    const respondedAt=now();
    if(STUDY_TRACKING){
      STUDY_TRACKING.recordAttempt(session,itemId,{response,isCorrect,selfReported,respondedAt});
    }else{
      const elapsed=Math.max(0,new Date(respondedAt)-new Date(item.startedAt));
      item.attemptCount=(Number.isInteger(item.attemptCount)?item.attemptCount:0)+1;
      if(item.firstResponseAt==null){item.firstResponseAt=respondedAt;item.firstResponseMs=elapsed;item.firstAnswerCorrect=typeof isCorrect==="boolean"?isCorrect:null}
      item.answersTried=item.answersTried||[];item.answersTried.push({at:respondedAt,response:response==null?null:String(response),isCorrect:typeof isCorrect==="boolean"?isCorrect:null,selfReported:!!selfReported});
      if(isCorrect===true||selfReported===true){item.completed=true;item.selfReported=!!selfReported;item.completedAt=respondedAt;item.totalResponseMs=elapsed}
      session.activeItemId=itemId;
    }
    ensureSchoolQuestRecord(questId,contentVersion,progress);
    return await save(reason);
  }

  async function recordSchoolQuestAccess({questId,contentVersion,worldId,itemId,kind,progress,reason="School Quest access"}={}){
    const access=schoolQuestAccess();
    if(!access.allowed){alert(access.message);return false}
    if(!evidenceSessionAllowed())return false;
    const session=activeSchoolQuestSession(questId,worldId);
    const item=session?.items?.find(x=>x.itemId===itemId);
    if(!session||!item||!progress)return false;
    if(STUDY_TRACKING)STUDY_TRACKING.recordAccess(session,itemId,kind);
    else{
      if(kind==="READ_ALOUD")item.readAloudCount=(item.readAloudCount||0)+1;
      if(kind==="HINT")item.hintCount=(item.hintCount||0)+1;
    }
    ensureSchoolQuestRecord(questId,contentVersion,progress);
    return await save(reason);
  }

  async function endSchoolQuestStudySession({questId,contentVersion,worldId,progress,status="COMPLETED",reason="School Quest end study session"}={}){
    const access=schoolQuestAccess();
    if(!access.allowed){alert(access.message);return false}
    const session=activeSchoolQuestSession(questId,worldId);
    if(session){
      if(STUDY_TRACKING)STUDY_TRACKING.endSession(session,{status,completedAt:now()});
      else{session.status=status;session.completedAt=now();session.activeItemId=null}
    }
    if(progress)ensureSchoolQuestRecord(questId,contentVersion,progress);
    return await save(reason);
  }

  async function backfillLegacySchoolQuestHistory(){
    if(!SCHOOL_PLAN?.reconstructLegacyHistory || !state || firstRunDecisionRequired || storageRecoveryIssue)return true;
    state.studySessions=state.studySessions||[];
    state.schoolExposures=state.schoolExposures||[];
    const quests=state.studyQuests||{};
    for(const record of Object.values(quests)){
      if(!record?.questId || !record?.progress || record.historyBackfillVersion>=1)continue;
      if(!record.migratedFromLegacyKey)continue;
      const reconstructed=SCHOOL_PLAN.reconstructLegacyHistory(record.progress,now());
      if(!reconstructed)continue;
      for(const exp of reconstructed.exposures||[]){
        const id=`sq_exp:${record.questId}:${exp.itemId}`;
        if(state.schoolExposures.some(x=>x.id===id))continue;
        state.schoolExposures.push({
          id,
          learnerId:CONTENT.student.id,
          questId:record.questId,
          contentVersion:record.contentVersion??1,
          subject:reconstructed.subject||"Language Arts",
          supportLane:"SCHOOL_SUCCESS",
          worldId:exp.worldId||null,
          itemId:exp.itemId,
          targetId:exp.targetId||exp.itemId,
          label:exp.label||null,
          exposureType:"INSTRUCTION_PRESENTED",
          instruction_exposure_status:"PRIOR_INSTRUCTION",
          evidenceClass:null,
          diagnosticEvidence:false,
          firstExposedAt:reconstructed.reconstructedAt,
          timestampPrecision:"APPROXIMATE_MIGRATION_TIME",
          provenance:"RECONSTRUCTED_FROM_GAME_STATE",
          note:"Exposure reconstructed from preserved School Quest completion state; original exposure time and first-attempt performance were not recorded."
        });
      }
      if(reconstructed.items?.length){
        const sid=`sq_reconstructed:${record.questId}`;
        if(!state.studySessions.some(x=>x.id===sid)){
          state.studySessions.push({
            id:sid,
            learnerId:CONTENT.student.id,
            questId:record.questId,
            contentVersion:record.contentVersion??1,
            subject:reconstructed.subject||"Language Arts",
            supportLane:"SCHOOL_SUCCESS",
            worldId:null,
            startedAt:null,
            completedAt:null,
            status:"RECONSTRUCTED",
            source:"SCHOOL_QUEST",
            diagnosticEvidence:false,
            timingAvailable:false,
            note:"Completion history preserved from the pre-analytics game record. First-try accuracy, attempts, and response times are unavailable.",
            items:reconstructed.items
          });
        }
      }
      record.historyBackfillVersion=1;
      record.historyBackfilledAt=now();
    }
    return await save("backfill legacy School Quest exposure and study history");
  }

  async function migrateLegacySchoolQuest(){
    if(!SCHOOL_PLAN?.legacyMigrationCandidate || !state || firstRunDecisionRequired || storageRecoveryIssue)return true;
    const candidate=SCHOOL_PLAN.legacyMigrationCandidate();
    if(!candidate)return true;
    state.studyQuests=state.studyQuests||{};
    const existing=state.studyQuests[candidate.questId];

    if(existing){
      if(existing.migrationStatus==="COPIED_PENDING_VERIFY"){
        const disk=await idbGet(STATE_KEY).catch(()=>null);
        const verified=JSON.stringify(disk?.studyQuests?.[candidate.questId]?.progress||null)===JSON.stringify(existing.progress||null);
        if(!verified)return false;
        existing.migrationStatus="VERIFIED";
        existing.migrationVerifiedAt=now();
        state.studyQuests[candidate.questId]=existing;
        return await save("verify legacy School Quest migration");
      }
      return true;
    }

    state.studyQuests[candidate.questId]={
      questId:candidate.questId,
      contentVersion:candidate.contentVersion,
      gameSchemaVersion:candidate.progress.version,
      progress:JSON.parse(JSON.stringify(candidate.progress)),
      migratedFromLegacyKey:candidate.legacyKey,
      migrationStatus:"COPIED_PENDING_VERIFY",
      migratedAt:now(),
      legacyKeyRetainedReadOnly:true,
      updatedAt:now()
    };
    if(!await save("copy legacy School Quest into learner record"))return false;

    const disk=await idbGet(STATE_KEY).catch(()=>null);
    const copied=state.studyQuests[candidate.questId];
    const verified=JSON.stringify(disk?.studyQuests?.[candidate.questId]?.progress||null)===JSON.stringify(copied.progress||null);
    if(!verified)return false;
    copied.migrationStatus="VERIFIED";
    copied.migrationVerifiedAt=now();
    state.studyQuests[candidate.questId]=copied;
    return await save("verify legacy School Quest migration");
  }

  function schoolPlanView(){
    if(!SCHOOL_PLAN)return shell("<div class=\"card\"><h2>School Plan</h2><p class=\"muted\">School Plan module unavailable.</p></div>");
    const access=schoolQuestAccess();
    if(!access.allowed){
      return shell(`<div class="card"><span class="pill warn">SCHOOL QUEST LOCKED</span><h2 style="margin-top:10px">School Plan</h2><p class="muted">${escapeHTML(access.message)}</p><p class="small">Level-Up will not run School Quest outside the same audited runtime gate used for learner sessions.</p></div>`);
    }
    return shell(schoolSubjectLinks()+'<section class="card"><h2>Current learning plans</h2><p>Use Science, Math, or ELA above for the current teaching sequences. Earlier novel practice remains below with its existing progress.</p></section>'+SCHOOL_PLAN.render(escapeHTML));
  }

  function refreshPSATBridge(){
    if(getRoute()!=="psat-bridge")return;
    document.getElementById("app").innerHTML=shell(PSAT_BRIDGE?.render?.()||"<p>PSAT bridge unavailable.</p>");
    renderSaveStatus();
  }

  function refreshSchoolPlan(){
    if(getRoute()!=="school-plan")return;
    document.getElementById("app").innerHTML=schoolPlanView();
    renderSaveStatus();
    SCHOOL_PLAN?.bindLiveTimer?.();
    window.scrollTo({top:0,behavior:"smooth"});
  }

  function readSchoolPlan(){
    if(!SCHOOL_PLAN)return;
    speak(SCHOOL_PLAN.readText());
  }

  function schoolSubjectLinks(selected=""){
    return '<div class="card subject-switch" aria-label="Choose a subject">'+[['science','track-b','Science'],['math','track-b-math','Math'],['ela','track-b-ela','ELA'],['coding','track-b-coding','Coding']].map(([id,route,label])=>'<button class="btn '+(id===selected?'primary':'')+'" aria-pressed="'+(id===selected)+'" onclick="location.hash=\''+route+'\'">'+label+'</button>').join("")+'</div>';
  }

  function codingView(){if(window.LEVEL_UP_REPAIR)return shell(window.LEVEL_UP_REPAIR.subject(state,'coding',studentRuntimeAllowed()));return shell(schoolSubjectLinks('coding')+(HOMEWORK?.codingView()||'')+'<section class="card"><h3>Learn and practice coding</h3><div class="science-lesson-grid">'+(CONTENT.coding||[]).map(l=>lessonCard(l,'coding')).join('')+'</div></section>');}

  function academicTrackB(subject){
    if(window.LEVEL_UP_REPAIR)return shell(window.LEVEL_UP_REPAIR.subject(state,subject,studentRuntimeAllowed()));
    const plan=CONTENT.academicLearningPlans?.[subject];
    if(!plan)return shell(schoolSubjectLinks(subject)+'<section class="card"><h2>Learning plan unavailable</h2><p>Refresh the app to load the current teaching content.</p></section>');
    const label=subject==='math'?'Math':'ELA';
    const cards=plan.groups.map(g=>'<section class="card c12"><h3>'+escapeHTML(g.title)+'</h3><div class="science-lesson-grid">'+g.ids.map(lessonById).filter(Boolean).map(l=>lessonCard(l,subject)).join("")+'</div></section>').join("");
    const start='<button class="btn primary" '+(studentRuntimeAllowed()?'':'disabled')+' onclick="window.MLUL.startLesson(\''+plan.firstLessonId+'\',\''+subject+'\')">Start '+label+' foundations</button>';
    const application=subject==='ela'?'<section class="card c12"><h3>Bring your book and packet</h3><p>Use your assigned copy of <em>The Wanderings of Odysseus</em> by Rosemary Sutcliff and the school packet. These lessons teach the skills with original practice examples. Apply them to your assigned pages using real details and page references.</p><p>Current reading: Prologue and The Sacker of Cities (pages 1–6), The Cyclops (7–16), and The Lord of the Winds (17–22), as named in the reviewed packets. Check your edition and the teacher’s directions before continuing.</p><p class="small muted">Writing is saved for adult review, not automatically graded. The app does not submit school assignments.</p></section>':'<section class="card c12"><h3>Bring the method back to class</h3><p>Use the graphing notes and assigned practice: define variables and units → find slope and starting value → write the rule → plot and check → state domain and range in context. Use the algebra bridge below when calculations get in the way.</p><p class="small muted">Practice here does not mark school assignments turned in. No new assessment due date was confirmed.</p></section>';
    return shell(schoolSubjectLinks(subject)+'<div class="grid"><section class="card c12"><span class="pill info">'+label+' learning plan</span><h2>'+escapeHTML(plan.title)+'</h2><p>'+escapeHTML(plan.note)+'</p><p class="small muted">One teaching block → worked model → guided practice → less help → independent check → mixed practice → delayed retrieval and transfer.</p>'+start+'</section>'+application+cards+'</div>');
  }

  function trackB(subject="science"){
    if(window.LEVEL_UP_REPAIR)return shell(window.LEVEL_UP_REPAIR.subject(state,subject,studentRuntimeAllowed()));
    if(subject!=='science')return academicTrackB(subject);
    const plan=CONTENT.scienceLearningPlan;
    const groups=plan?.groups||[{title:"Physical Science",note:"",ids:CONTENT.science.map(l=>l.id)}];
    const cards=groups.map(g=>'<section class="card c12"><h3>'+escapeHTML(g.title)+'</h3><p class="small muted">'+escapeHTML(g.note)+'</p><div class="science-lesson-grid">'+g.ids.map(id=>lessonById(id)).filter(Boolean).map(l=>lessonCard(l,"science")).join("")+'</div></section>').join("");
    const first=plan?.firstLessonId;
    const start=first?'<button class="btn primary" '+(studentRuntimeAllowed()?'':'disabled')+' onclick="window.MLUL.startLesson(\''+first+'\',\'science\')">Start motion foundations</button>':'';
    return shell(schoolSubjectLinks('science')+'<div class="grid"><section class="card c12"><span class="pill info">Science learning plan · updated November 18</span><h2>Learn the science. Then use it.</h2><p>Current priority: Motion & Forces. Learn speed, velocity, acceleration, graphs, force diagrams, mass, weight, and gravity. Use the Daily Tasks page to connect teaching with schoolwork.</p><p class="small muted">One teaching block at a time → worked model → guided practice → less help → independent check → mixed review → delayed retrieval and transfer.</p>'+start+'<button class="btn" onclick="location.hash=\'science-homework\'">Homework, quizzes & games</button><p class="small muted">'+"Use the current motion sequence first. Circuits, Waves, and Energy remain available for semester review."+'</p></section>'+cards+(window.LEVEL_UP_SCHOOL_SCIENCE?.renderExplorer()||"")+'<section class="card c8"><h3>Prepare your motion and gravity lab work</h3><ol>'+(plan?.labSteps||[]).map(s=>'<li>'+escapeHTML(s)+'</li>').join("")+'</ol><a class="btn" href="'+escapeHTML(plan?.simulatorUrl||"https://phet.colorado.edu")+'" target="_blank" rel="noopener noreferrer">Open the current science simulator</a><p class="small muted">Examples inside these lessons are practice values. Your lab explanation must use your actual observations.</p></section><section class="card c4"><h3>Math Bridge when needed</h3><p class="small muted">Use this when number operations or formula rearrangement blocks the science. Use it alongside the current science lesson.</p><div class="stack">'+CONTENT.math.filter(l=>!l.unit).map(l=>lessonCard(l,"math")).join("")+'</div><h3>Later curriculum</h3><p class="small muted">Force/Motion is now the current teaching focus. Matter remains in the full curriculum map; confirm its place in the final-exam scope with the teacher.</p></section></div>');
  }

  function lessonCard(l,subject){
    const st=lessonStatus(l.id);const explanationPill=st.pendingExplanationCount?'<span class="pill warn">Explanation awaiting review</span>':"";const prereqReady=isReady(l);const usable=studentRuntimeAllowed() && prereqReady;
    const pill=!studentRuntimeAllowed()?`<span class="pill warn">Pilot gate</span>`:st.status==="COMPLETED"?`<span class="pill good">Completed · ${st.score}%</span>`:prereqReady?`<span class="pill info">Ready</span>`:`<span class="pill warn">Prerequisite first</span>`;
    return `<div class="lesson-card ${usable?"":"locked"}"><h3>${escapeHTML(l.title)}</h3><div class="row"><span class="pill purple">${escapeHTML(l.schoolTag)}</span><span class="pill">${l.minutes}</span>${pill}${explanationPill}</div><div class="lesson-actions"><button class="btn ${st.status==="COMPLETED"?"good":"primary"}" ${usable?"":"disabled"} onclick="window.MLUL.startLesson('${l.id}','${subject}')">${!studentRuntimeAllowed()?"Open audited app":st.status==="COMPLETED"?"Review lesson":"Start lesson"}</button></div></div>`
  }

  function scienceTeachesFirst(id){return id==="SCI.MOTION.FORCES"||id==="SCI.MOTION.NEWTON_2";}

  async function startLesson(id,subject,openTeaching=false){
    if(!evidenceSessionAllowed())return;
    if(state.scienceGapActiveSession?.status==="ACTIVE"){alert("Finish the active Science Gap session before starting new teaching, so its baseline stays interpretable.");return;}
    if(recoverableSession()){alert("Resume or end the preserved lesson before starting another one.");return;}
    if(!studentRuntimeAllowed()){blockStudentRuntime();return}
    const lesson=lessonById(id);if(!lesson)return;
    if(!isReady(lesson)){alert("Finish the prerequisite first.");return}
    const usePlacement = !openTeaching && !scienceTeachesFirst(id);
    if(usePlacement&&window.LEVEL_UP_SCIENCE_CLASSWORK?.passed(state,id)){
      document.getElementById("app").innerHTML=shell(`<section class="card"><h2>${escapeHTML(lesson.title)}</h2><p>Your earlier quick check is saved.</p>${classworkHandoff(id)}<button class="btn" onclick="window.MLUL.reteachLesson('${id}','science')">Open teaching</button></section>`);
      renderSaveStatus();return;
    }
    const ok=await persistenceHealthCheck();renderSaveStatus();
    if(!ok){alert("The app cannot verify persistence, so the lesson will not start.");return}
    const session={id:`sess_${Date.now()}`,mode:"LESSON",track:"B",subject,lessonId:id,startedAt:now(),phase:"TEACH",instructionDelivered:lesson.stagedTeach===true,teachIndex:0,targetIds:[...(lesson.targetIds||[])],itemIndex:0,responses:[],access_policy:{allowed_access_conditions:[...ACCESS_CONDITIONS],extra_processing_available:true,parent_verbatim_available:true},teach_access_condition:null,teach_access_condition_source:"UNRECORDED",status:"ACTIVE"};
    const classwork=window.LEVEL_UP_SCIENCE_CLASSWORK?.get(id);
    if(classwork&&usePlacement){
      session.phase="LESSON_PLACEMENT";
      session.instructionDelivered=false;
      session.placement={version:"2026-11-28-v1",prompts:classwork.prompts,attempts:[],purpose:"LESSON_ROUTING_ONLY",masteryEvidence:false};
    }
    if(id==="SCI.MOTION.NEWTON_2")session.secondLawConceptTeaching=true;
    session.questionSnapshot=JSON.parse(JSON.stringify(lesson.checks));session.questionBankVersion="2026-11-27-review-r3";
    state.activeSession=session;upsertSessionRecord(session);
    if(!await save("start lesson"))return;
    current={lesson,session};
    if(session.phase==="LESSON_PLACEMENT")renderSciencePlacement();else renderLessonTeach();
  }

  function classworkHandoff(lessonId){
    const classwork=window.LEVEL_UP_SCIENCE_CLASSWORK?.get(lessonId);
    if(!classwork)return "";
    const items=[classwork.assignment,classwork.additionalAssignment].filter(Boolean);
    return `<section class="card"><h3>Apply it to your classwork</h3>${items.map(item=>`<p>${escapeHTML(item.task)}</p><a class="btn primary" target="_blank" rel="noopener noreferrer" href="${escapeHTML(item.url)}">${escapeHTML(item.title)}</a>`).join("")}</section>`;
  }

  function renderSciencePlacement(){
    const {lesson,session}=current, placement=session.placement;
    const onResult=session.phase==="LESSON_PLACEMENT_RESULT";
    const position=placement.attempts.length;
    const body=onResult
      ? `<h3>Ready to try your classwork</h3><p>You answered the check questions and reported working without hints. You can still open the teaching.</p>${classworkHandoff(lesson.id)}<button class="btn" onclick="window.MLUL.routeSciencePlacement('teach')">Open teaching</button><button class="btn" onclick="window.MLUL.routeSciencePlacement('finish')">Finish this check</button>`
      : `<h3>Quick check · ${position+1} of ${placement.prompts.length}</h3><p>Try it before opening the example.</p><label for="freeAnswer">${escapeHTML(placement.prompts[position][0])}</label><input type="text" id="freeAnswer" maxlength="120"><label class="homework-check"><input type="checkbox" id="selfReportNoHelp">I worked this out without hints.</label><button class="btn primary" onclick="window.MLUL.routeSciencePlacement('answer')">Submit answer</button><button class="btn" onclick="window.MLUL.routeSciencePlacement('teach')">Show me how</button><button class="btn" onclick="window.MLUL.saveAndExit()">Save &amp; Exit</button>`;
    document.getElementById("app").innerHTML=shell(`<section class="card"><h2>${escapeHTML(lesson.title)}</h2>${body}</section>`);
    renderSaveStatus();restoreDraftToUI();bindDraftAutosave();
  }

  let placementSaving=false;
  async function routeSciencePlacement(action){
    if(placementSaving||!current||!saveHealthy||!evidenceSessionAllowed())return;
    const {session}=current;
    if(!["LESSON_PLACEMENT","LESSON_PLACEMENT_RESULT"].includes(session.phase))return;
    const placement=session.placement;
    if(action==="answer"){
      if(session.phase!=="LESSON_PLACEMENT")return;
      const response=document.getElementById("freeAnswer")?.value.trim();
      if(!response){alert("Enter your answer, or select Show me how.");return;}
      const selfReportedNoHelp=document.getElementById("selfReportNoHelp")?.checked===true;
      const index=placement.attempts.length;
      const correct=window.LEVEL_UP_SCIENCE_CLASSWORK.check([placement.prompts[index]],[response])[0];
      placement.attempts.push({response,correct,selfReportedNoHelp,access:placement.readAloudItems?.includes(index)?"SYSTEM_READ_ALOUD":null,at:now()});
      if(placement.attempts.length===placement.prompts.length){
        if(placement.attempts.every(item=>item.correct&&item.selfReportedNoHelp))session.phase="LESSON_PLACEMENT_RESULT";
        else action="teach";
      }
    }
    if(action==="teach"){
      session.phase="TEACH";
      session.instructionDelivered=true;
      if(current.lesson.id==="SCI.MOTION.NEWTON_2"&&placement.attempts[0]?.correct&&placement.attempts[0].selfReportedNoHelp&&placement.attempts[1]&&!placement.attempts[1].correct){
        session.teachIndex=2;
      }
    }else if(action==="finish"&&session.phase==="LESSON_PLACEMENT_RESULT"){
      session.completedAt=now();
      session.status="COMPLETED";
    }
    clearTimeout(draftSaveTimer);
    session.draft=null;
    state.activeSession=session.status==="COMPLETED"?null:session;
    upsertSessionRecord(session);
    placementSaving=true;
    try{
      if(!await save("save lesson placement"))return;
      if(session.status==="COMPLETED"){current=null;location.hash="track-b";render();}
      else if(session.phase==="TEACH")renderLessonTeach();
      else renderSciencePlacement();
    }finally{placementSaving=false;}
  }

  function renderLessonTeach(){
    const {lesson,session}=current,staged=lesson.stagedTeach===true,index=Math.min(session.teachIndex||0,lesson.teach.length-1),last=!staged||index===lesson.teach.length-1;
    const blocks=staged?[lesson.teach[index]]:lesson.teach;
    const teaching=blocks.map((t,i)=>`<div class="teacher"><strong>${escapeHTML(staged?t[0]:'Teach '+(i+1))}</strong><p>${escapeHTML(staged?t[1]:t.join(' '))}</p></div>`).join('');
    const classworkDiagram=(index===1||index===2&&lesson.id==="SCI.MOTION.NEWTON_2")?window.LEVEL_UP_SCIENCE_CLASSWORK?.diagram(lesson.id,index):"";
    const diagram=classworkDiagram||(staged&&index===1?(lesson.motionDiagram?window.LEVEL_UP_MOTION?.diagram(lesson.motionDiagram):lesson.academicDiagram?window.LEVEL_UP_SCHOOL_ACADEMICS?.diagram(lesson.academicDiagram):window.LEVEL_UP_SCHOOL_SCIENCE?.diagram(lesson.diagram)):'');
    const secondLaw=lesson.id==="SCI.MOTION.NEWTON_2";
    const exampleIndex=secondLaw?window.LEVEL_UP_SCIENCE_CLASSWORK.secondLawExampleIndex(index):null;
    const rebuilt=secondLaw||lesson.id==="SCI.MOTION.FORCES";
    const model=secondLaw?window.LEVEL_UP_SCIENCE_CLASSWORK.secondLawScreen(index,session.secondLawRevealed?.[exampleIndex]):VISUAL_TEACHING?.supported(lesson)?VISUAL_TEACHING.render(lesson,session):(diagram||'')+teaching;
    const access=window.LEVEL_UP_REPAIR?'':`<label>How was this block accessed?</label><select id="teachAccess" onchange="window.MLUL.markAccessObserved(this)">${accessOptions(session.teach_access_condition)}</select>`;
    const response=last&&!rebuilt?'<label for="sayBack">Your explanation (optional)</label><p>Explain the idea in your own words. A parent can type your exact words.</p><textarea id="sayBack" rows="3"></textarea>':'';
    const activity=window.LEVEL_UP_PROGRESSION?.activity(lesson,session);
    const participation=activity?.applies&&activity.message?`<p class="model-result" role="status">${escapeHTML(activity.message)}</p>`:'';
    const nextLabel=secondLaw?["Next: name the idea","Next: define mass","Next: define net force","Next: find force","Next: find mass","Next: use larger numbers","Next: find mass with big numbers","Next: choose the operation"][index]:lesson.id==="SCI.MOTION.FORCES"?["Next: find net force","Next: compare loads","Next: balance the pushes"][index]:VISUAL_TEACHING?.supported(lesson)?['Follow the example','Try the model','Explain what changed'][index]:['Follow the example','Try an example','Explain the rule'][index];
    const reveal=secondLaw&&exampleIndex>0&&exampleIndex<5&&!session.secondLawRevealed?.[exampleIndex];
    const choiceButtons=exampleIndex===3?[["Force","force"],["Mass","mass"]]:[["Acceleration","acceleration"],["Force","force"]];
    const next=reveal&&exampleIndex>=3?choiceButtons.map(([label,choice])=>`<button class="btn primary" onclick="window.MLUL.scienceTeachingAction('${choice}')">${label}</button>`).join(""):reveal?'<button class="btn primary" onclick="window.MLUL.scienceTeachingAction(\'reveal\')">Show calculation</button>':last?`<button class="btn primary" ${activity?.applies&&!activity.ready?'disabled':''} onclick="window.MLUL.beginChecks()">Continue to supported practice</button>`:`<button class="btn primary" ${activity?.applies&&!activity.ready?'disabled':''} onclick="window.MLUL.advanceScienceTeach()">${nextLabel||'Continue'}</button>`;
    document.getElementById('app').innerHTML=shell(`<div id="studentLesson" class="card${rebuilt?" science-rebuild":""}"><span class="pill purple">${escapeHTML(lesson.schoolTag)}</span><h2>${escapeHTML(lesson.title)}</h2><p>${staged?'Step '+(index+1)+' of '+lesson.teach.length:'Teaching'} · Work at your pace.</p>${secondLaw?teaching:""}${model}${secondLaw&&session.secondLawChoices?.[exampleIndex]?`<p>${secondLawChoiceFeedback(exampleIndex,session.secondLawChoices[exampleIndex])}</p>`:""}${rebuilt?scienceTeachingHelp():window.LEVEL_UP_REPAIR?.exercise(lesson,session)||''}${lesson.id==='SCI.MOTION.MAGNETS'?window.LEVEL_UP_REPAIR?.schoolwork(false)||'':''}${access}${response}${participation}<div class="row">${rebuilt&&index>0?'<button class="btn" onclick="window.MLUL.scienceTeachingAction(\'back\')">Back</button>':''}${next}<button class="btn" onclick="window.MLUL.manualSave()">Save</button><button class="btn" onclick="window.MLUL.saveAndExit()">Save & Exit</button></div></div>`);
    renderSaveStatus();restoreDraftToUI();bindDraftAutosave();window.scrollTo({top:0,behavior:'smooth'});
  }

  function secondLawChoiceFeedback(index,choice){
    if(index===3)return choice==="force"?"You picked force. Mass and acceleration are given.":"You picked mass. It’s already given, so force is the unknown.";
    return choice==="acceleration"?"You picked acceleration. Dividing by it leaves mass.":"You picked force. Divide by acceleration to leave mass on its own.";
  }

  function scienceTeachingHelp(){
    return `<details><summary>I don’t know yet</summary><p>Where did it get confusing?</p><div class="row">${['Too many words','I don’t get the picture','I forgot the rule','I don’t know what to tap'].map((label,index)=>`<button class="btn" onclick="window.MLUL.scienceTeachingAction('${index}')">${label}</button>`).join("")}</div><p id="scienceTeachingHint" role="status"></p></details>`;
  }

  async function scienceTeachingAction(action){
    if(!current||current.session.phase!=="TEACH"||!saveHealthy||!evidenceSessionAllowed())return;
    const {session,lesson}=current;
    if(!["SCI.MOTION.FORCES","SCI.MOTION.NEWTON_2"].includes(lesson.id))return;
    const index=session.teachIndex||0;
    const exampleIndex=window.LEVEL_UP_SCIENCE_CLASSWORK.secondLawExampleIndex(index);
    const choosing=lesson.id==="SCI.MOTION.NEWTON_2"&&((exampleIndex===3&&["force","mass"].includes(action))||(exampleIndex===4&&["acceleration","force"].includes(action)));
    if(choosing){
      session.secondLawChoices={...session.secondLawChoices,[exampleIndex]:action};
      action="reveal";
    }
    if(action==="reveal")session.secondLawRevealed={...session.secondLawRevealed,[exampleIndex]:true};
    else if(action==="back")session.teachIndex=Math.max(index-1,0);
    else session.scienceTeachingHelp=[...(session.scienceTeachingHelp||[]),{step:index,reason:Number(action),at:now(),assistance_level:"HINTED",masteryEvidence:false}];
    upsertSessionRecord(session);
    if(!await save("science teaching action"))return;
    if(action==="back"||action==="reveal"){renderLessonTeach();return;}
    const screen=document.getElementById("studentLesson"),hint=document.getElementById("scienceTeachingHint");
    const rule=lesson.id==="SCI.MOTION.NEWTON_2"?"F = m × a. To find mass, divide F by a.":"Choose one object. Add its forces with their direction signs.";
    if(!hint)return;
    hint.textContent=["Choose one thing to look at first.", "Trace the arrows from the cart to their tips.",rule,"Look for the highlighted button."][Number(action)];
    if(action==="1")screen?.querySelector("svg")?.style.setProperty("outline","3px solid #38bdf8");
    if(action==="3")screen?.querySelector(".visual-workshop button, .btn.primary")?.style.setProperty("outline","3px solid #38bdf8");
    if(action==="0"){speak(hint.textContent);}
  }

  async function showAcademicHow(){
    if(!current||current.session.phase!=="TEACH"||current.lesson.stagedTeach&&(current.session.teachIndex||0)!==2||!saveHealthy||!evidenceSessionAllowed())return false;
    clearTimeout(draftSaveTimer);captureDraftFromUI();const session=current.session,previous=JSON.parse(JSON.stringify(session)),index=session.teachIndex||0;
    let change;try{change=window.LEVEL_UP_ACADEMIC_ACTIVITIES.helpTransition(current.lesson,session);}catch(error){alert(error.message);return false;}
    const old=session.studentExercise?.[index];if(old)session.studentExerciseArchive=[...(session.studentExerciseArchive||[]),{step:index,activity:JSON.parse(JSON.stringify(old)),archivedAt:now()}];
    session.academicHelp=[...(session.academicHelp||[]),{...change.help,at:now()}];session.studentExercise={...(session.studentExercise||{}),[index]:change.next};
    if(session.draft)delete session.draft.academicResponse;state.activeSession=session;upsertSessionRecord(session);
    if(!await save("worked example and fresh supported retry")){if(current){current.session=previous;state.activeSession=previous;upsertSessionRecord(previous);}return false;}
    renderLessonTeach();return true;
  }

  async function respondAcademicActivity(response){
    if(!current||current.session.phase!=="TEACH"||current.lesson.stagedTeach&&(current.session.teachIndex||0)!==2||!saveHealthy||!evidenceSessionAllowed())return false;
    const A=window.LEVEL_UP_ACADEMIC_ACTIVITIES,definition=A?.config(current.lesson,current.session);if(!definition)return false;
    let outcome;try{outcome=A.evaluate(current.lesson,response,current.session);}catch(error){alert(error.message);return false;}
    clearTimeout(draftSaveTimer);captureDraftFromUI();const session=current.session,index=session.teachIndex||0;
    const previous=session.studentExercise?JSON.parse(JSON.stringify(session.studentExercise)):null;
    const old=session.studentExercise?.[index],same=old?.activityId===definition.id;
    if(old&&!same)session.studentExerciseArchive=[...(session.studentExerciseArchive||[]),{step:index,activity:JSON.parse(JSON.stringify(old)),archivedAt:now()}];
    const attempt={...outcome,helpUsed:old?.helpUsed===true,at:now(),assistance_level:"GUIDED",instruction_exposure_status:"PRIOR_INSTRUCTION",interaction_purpose:"PRACTICE",masteryEvidence:false};
    session.studentExercise={...(session.studentExercise||{}),[index]:{...outcome,variant:old?.variant||0,helpUsed:old?.helpUsed===true,attempts:[...(same?old.attempts||[]:[]),attempt],interaction_purpose:"PRACTICE",masteryEvidence:false}};
    state.activeSession=session;upsertSessionRecord(session);
    if(!await save("lesson-specific guided activity")){if(current?.session){if(previous)current.session.studentExercise=previous;else delete current.session.studentExercise;}return false;}
    const y=window.scrollY||0;renderLessonTeach();window.scrollTo({top:y,behavior:"instant"});return true;
  }

  async function changeTeachingModel(action,value){
    if(!current||current.session.phase!=="TEACH"||!VISUAL_TEACHING?.supported(current.lesson))return false;
    if(!saveHealthy||!evidenceSessionAllowed())return false;
    clearTimeout(draftSaveTimer);captureDraftFromUI();
    const {lesson,session}=current,index=session.teachIndex||0;
    const beforeModel=VISUAL_TEACHING.modelFor(lesson,session);
    let next;try{next=VISUAL_TEACHING.reduce(lesson,index,beforeModel,action,value);}catch(error){alert("That model change could not be applied: "+error.message);return false;}
    const previous=session.teachingLab?JSON.parse(JSON.stringify(session.teachingLab)):null;
    if(!session.teachingLab)session.teachingLab={version:1,steps:{},actions:[]};
    session.teachingLab.steps[index]=next;
    session.teachingLab.actions=[...session.teachingLab.actions.slice(-99),{at:now(),step:index,action,changed:JSON.stringify(beforeModel)!==JSON.stringify(next),interaction_purpose:"PRACTICE",masteryEvidence:false}];
    if(action==="webCode"||action==="reset"){if(session.draft)delete session.draft.teachingCode;}
    state.activeSession=session;upsertSessionRecord(session);
    // Queue speech within the prediction tap, before the asynchronous save.
    if(action==="predictLoad"&&beforeModel.loadPrediction==null&&"speechSynthesis" in window){
      speak("Same net force: double the load, half the acceleration.");
    }
    if(!await save("visual teaching model change")){
      if(current?.session){if(previous)current.session.teachingLab=previous;else delete current.session.teachingLab;upsertSessionRecord(current.session);}
      alert("That change was not saved. Your last saved model is preserved.");return false;
    }
    const scroll=window.scrollY||0;renderLessonTeach();window.scrollTo({top:scroll,behavior:"instant"});
    return true;
  }

  async function advanceScienceTeach(){
    if(!current?.lesson.stagedTeach||current.session.phase!=="TEACH")return;
    if(!saveHealthy){alert("Saving must be repaired before continuing.");return;}
    if(!evidenceSessionAllowed())return;
    const gate=window.LEVEL_UP_PROGRESSION?.activity(current.lesson,current.session);
    if(gate?.applies&&!gate.ready){alert(gate.message);return false;}
    const previousIndex=current.session.teachIndex||0;
    captureDraftFromUI();
    current.session.teach_access_condition=current.session.draft?.access_condition||current.session.teach_access_condition;
    current.session.teach_access_condition_source=current.session.draft?.access_condition_source||current.session.teach_access_condition_source;
    if(VISUAL_TEACHING?.supported(current.lesson)){
      if(!current.session.teachingPageAccess)current.session.teachingPageAccess={};
      current.session.teachingPageAccess[previousIndex]={...(current.session.teachingPageAccess[previousIndex]||{}),access_condition:current.session.teach_access_condition,access_condition_source:current.session.teach_access_condition_source};
      current.session.teach_access_condition=null;current.session.teach_access_condition_source="UNRECORDED";
    }
    current.session.teachIndex=Math.min((current.session.teachIndex||0)+1,current.lesson.teach.length-1);
    current.session.instructionDelivered=true;
    current.session.draft=null;state.activeSession=current.session;upsertSessionRecord(current.session);
    if(!await save("advance science teaching block")){
      current.session.teachIndex=previousIndex;upsertSessionRecord(current.session);return;
    }
    speechSynthesis.cancel();renderLessonTeach();
  }

  function readTeach(){
    if(!("speechSynthesis" in window)){alert("Read-aloud is not supported in this browser.");return;}
    const blocks=current.lesson.stagedTeach?[current.lesson.teach[current.session.teachIndex||0]]:current.lesson.teach;
    let t=VISUAL_TEACHING?.supported(current.lesson)?VISUAL_TEACHING.readText(current.lesson,current.session.teachIndex||0,VISUAL_TEACHING.modelFor(current.lesson,current.session)):blocks.map(x=>x.join(" ")).join(" ");
    if(current.lesson.id==="SCI.MOTION.NEWTON_2"){
      const index=current.session.teachIndex||0;
      t+=" "+window.LEVEL_UP_SCIENCE_CLASSWORK.secondLawReadout(index,current.session.secondLawRevealed?.[window.LEVEL_UP_SCIENCE_CLASSWORK.secondLawExampleIndex(index)]);
    }
    t+=" "+(window.LEVEL_UP_ACADEMIC_ACTIVITIES?.narration(current.lesson,current.session)||"");
    if(current.lesson.id==="SCI.MOTION.MAGNETS")t+=" "+(window.LEVEL_UP_REPAIR?.schoolwork(false)||"").replace(/<[^>]*>/g," ").replaceAll("&amp;","&");
    current.session.teach_access_condition="SYSTEM_READ_ALOUD";
    current.session.teach_access_condition_source="OBSERVED";
    if(VISUAL_TEACHING?.supported(current.lesson)){
      if(!current.session.teachingPageAccess)current.session.teachingPageAccess={};
      current.session.teachingPageAccess[current.session.teachIndex||0]={access_condition:"SYSTEM_READ_ALOUD",access_condition_source:"OBSERVED",lastReadAt:now()};
    }
    const selector=document.getElementById("teachAccess");if(selector){selector.value="SYSTEM_READ_ALOUD";markAccessObserved(selector)}
    speak(t);clearTimeout(draftSaveTimer);captureDraftFromUI();void save("teach read-aloud access");
  }

  async function beginChecks(){
    const activity=window.LEVEL_UP_PROGRESSION?.activity(current?.lesson,current?.session);
    if(activity?.applies&&!activity.ready)return;
    const sayBack=(document.getElementById("sayBack")?.value??"").trim();
    const teachSelector=document.getElementById("teachAccess");
    const teachAccess=validAccessCondition(teachSelector?.value||current.session.teach_access_condition);
    const teachAccessSource=teachAccess ? (teachSelector?.dataset?.accessConditionSource||current.session.teach_access_condition_source||"UNRECORDED") : "UNRECORDED";
    current.session.teach_access_condition=teachAccess;
    current.session.teach_access_condition_source=teachAccessSource;
    if(sayBack){
      pushEvidenceOnce({id:`ev_${current.session.id}_think`,createdAt:now(),studentId:"michael",track:"B",evidence_class:"INFORMAL_TRACK_B",instruction_exposure_status:"PRIOR_INSTRUCTION",subject:current.session.subject,skillId:current.lesson.id,evidenceType:"THINK_ALOUD",rawResponse:sayBack,interpretation:null,assistance_level:assistanceLevelForSession(current.session),access_condition:teachAccess,access_condition_source:teachAccessSource,access_observation:{access_condition:teachAccess,access_condition_source:teachAccessSource,parent_verbatim_used:true,extra_processing_available:true}});
    }
    current.session.instructionDelivered=true;
    current.session.phase="CHECK_AFTER_TEACH";current.session.itemIndex=0;current.session.draft=null;state.activeSession=current.session;upsertSessionRecord(current.session);
    if(!await save("begin checks"))return;
    renderQuestion();
  }

  function renderQuestion(){
    const q=current.lesson.checks[current.session.itemIndex];
    const input=q.choices?q.choices.map((x,i)=>`<label class="choice"><input type="radio" name="answer" value="${i}"><span>${escapeHTML(x)}</span></label>`).join(''):q.rubric?'<textarea id="freeAnswer" rows="5" placeholder="Explain in your own words."></textarea>':'<input type="text" id="freeAnswer" placeholder="Type your answer. I do not know is allowed.">';
    const labels={GUIDED_PRACTICE:'Try with support',FADE_HELP:'Try with less help',INDEPENDENT_CHECK:'Try independently',MIX_OLD_AND_NEW:'Connect old and new',GENERALIZE:'Explain in a new situation'};
    const legacyAccess=window.LEVEL_UP_REPAIR?'':`<label>How was this question accessed?</label><select id="itemAccessCondition" onchange="window.MLUL.markAccessObserved(this)">${accessOptions(null)}</select><label>Any additional help on this item?</label><select id="itemAssistanceLevel">${assistanceOptions(current.session.draft?.assistance_level||null)}</select>`;
    const report=['INDEPENDENT_CHECK','MIX_OLD_AND_NEW'].includes(q.stage)?'<label class="homework-check"><input type="checkbox" id="selfReportNoHelp">I did this without help (my own report).</label>':'';
    document.getElementById('app').innerHTML=shell(`<div id="studentLesson" class="card"><span class="pill purple">${escapeHTML(current.lesson.schoolTag)}</span><h2>${labels[q.stage]||'Practice'} · ${current.session.itemIndex+1} of ${current.lesson.checks.length}</h2><p>Try the idea. You can ask for help.</p><div class="question">${escapeHTML(q.q)}</div>${q.support?`<p class="teacher"><strong>Support:</strong> ${escapeHTML(q.support)}</p>`:''}<div class="choices">${input}</div>${legacyAccess}${report}<div class="row"><label><input type="radio" name="confidence" value="sure">Sure</label><label><input type="radio" name="confidence" value="kinda">Kinda sure</label><label><input type="radio" name="confidence" value="guess">Guessing</label></div><div class="row"><button class="btn primary" onclick="window.MLUL.submitAnswer()">Submit answer</button><button class="btn" onclick="window.MLUL.manualSave()">Save</button><button class="btn" onclick="window.MLUL.saveAndExit()">Save & Exit</button></div><div id="feedback"></div></div>`);
    renderSaveStatus();restoreDraftToUI();bindDraftAutosave();
  }

  function readQuestion(){
    const q=current.lesson.checks[current.session.itemIndex];
    current.session.questionAccess={...(current.session.questionAccess||{}),[current.session.itemIndex]:{access_condition:"SYSTEM_READ_ALOUD",access_condition_source:"OBSERVED"}};const selector=document.getElementById("itemAccessCondition");if(selector){selector.value="SYSTEM_READ_ALOUD";markAccessObserved(selector)}
    speak(q.q+(q.choices?" Choices. "+q.choices.join(". "):""));clearTimeout(draftSaveTimer);captureDraftFromUI();void save("question read-aloud access");
  }

  async function submitAnswer(){
    const q=current.lesson.checks[current.session.itemIndex];let raw="",correct=false;
    if(q.choices){const chosen=document.querySelector("input[name=answer]:checked");if(!chosen){alert("Choose your answer first.");return}const idx=Number(chosen.value);raw=q.choices[idx];correct=idx===q.answer}
    else{const el=document.getElementById("freeAnswer");raw=el.value.trim();if(!raw){alert("Type your answer. 'I don't know' is allowed.");return}correct=q.rubric?null:window.LEVEL_UP_SCIENCE_CLASSWORK?.get(current.lesson.id)?window.LEVEL_UP_SCIENCE_CLASSWORK.correct(raw,q.free,q.q):answersMatch(raw,q.free)}
    const selfReportNoHelp=document.getElementById("selfReportNoHelp")?.checked===true;
    const confidence=document.querySelector("input[name=confidence]:checked")?.value||"not_recorded";
    const accessSelector=document.getElementById("itemAccessCondition");
    const accessCondition=validAccessCondition(accessSelector?.value??current.session.questionAccess?.[current.session.itemIndex]?.access_condition);
    const accessConditionSource=accessSelector?accessSourceFor(accessSelector,accessCondition):(current.session.questionAccess?.[current.session.itemIndex]?.access_condition_source||"UNRECORDED");
    const selectedAssistance=document.getElementById("itemAssistanceLevel")?.value;
    const additionalHelp=ASSISTANCE_LEVELS.includes(selectedAssistance)?selectedAssistance:null;
    const assistanceLevel=q.stage==="GUIDED_PRACTICE"?(["TAUGHT","PARENT_ASSISTED"].includes(additionalHelp)?additionalHelp:"GUIDED"):q.stage==="FADE_HELP"?(["GUIDED","TAUGHT","PARENT_ASSISTED"].includes(additionalHelp)?additionalHelp:"HINTED"):q.stage?additionalHelp:"TAUGHT";
    const ev={id:`ev_${current.session.id}_${current.session.itemIndex}`,createdAt:now(),studentId:"michael",track:"B",evidence_class:"INFORMAL_TRACK_B",instruction_exposure_status:"PRIOR_INSTRUCTION",subject:current.session.subject,skillId:current.lesson.id,itemId:q.id,prompt:q.q,rawResponse:raw,isCorrect:correct,confidence,self_report_no_help:selfReportNoHelp,self_report_source:selfReportNoHelp?"STUDENT_SELF_REPORT":null,additional_help_level:additionalHelp,assistance_condition_source:ASSISTANCE_LEVELS.includes(selectedAssistance)?"USER_REPORTED_IDENTITY_UNVERIFIED":"UNRECORDED",question_content_version:q.contentVersion||null,question_choices:q.choices?[...q.choices]:null,teaching_stage:q.stage||"CHECK_AFTER_TEACH",performance_mode:q.performanceMode||null,requires_review:!!q.rubric,review_rubric:q.rubric||null,assistance_level:assistanceLevel,access_condition:accessCondition,access_condition_source:accessConditionSource,access_observation:{access_condition:accessCondition,access_condition_source:accessConditionSource,extra_processing_available:true,parent_verbatim_available:true},interpretation:q.rubric?"Explanation saved; parent or teacher review required":correct?"immediate taught-response correct":"immediate taught-response needs more support"};
    pushEvidenceOnce(ev);pushSessionResponseOnce(current.session,ev);current.session.draft=null;state.activeSession=current.session;upsertSessionRecord(current.session);
    if(!await save("answer"))return;
    document.querySelectorAll("#learningPage input,#learningPage textarea,#learningPage select").forEach(x=>x.disabled=true);
    const submitButton=document.querySelector('button[onclick="window.MLUL.submitAnswer()"]');if(submitButton)submitButton.hidden=true;
    const fb=document.getElementById("feedback");fb.className="feedback "+(correct||q.parentReviewOnly?"good":"warn");fb.innerHTML=`<strong>${q.rubric?"Explanation saved for review":correct?"That fits the idea.":"Check this part:"}</strong>${q.parentReviewOnly?"":`<div class="small" style="margin-top:6px">${escapeHTML(q.why)}</div><div class="small muted" style="margin-top:6px">Read the explanation. Compare it with your answer.</div>`}<button class="btn primary" style="margin-top:10px" onclick="window.MLUL.nextQuestion()">${current.session.itemIndex===current.lesson.checks.length-1?"Finish lesson":"Next"}</button>`;
  }

  async function nextQuestion(){
    current.session.itemIndex++;
    if(current.session.itemIndex<current.lesson.checks.length){current.session.draft=null;state.activeSession=current.session;upsertSessionRecord(current.session);if(!await save("next question"))return;renderQuestion();return}
    await finishLesson();
  }

  async function reteachLesson(id,subject){if(current)return;return startLesson(id,subject,true);}

  async function finishLesson(){
    const r=current.session.responses;const scored=r.filter(x=>typeof x.isCorrect==="boolean");const pending=r.filter(x=>x.requires_review).length;const correct=scored.filter(x=>x.isCorrect).length;const total=scored.length;const score=total?Math.round(correct/total*100):null;
    const indep=scored.filter(x=>x.assistance_level==="INDEPENDENT"&&["INDEPENDENT_CHECK","MIX_OLD_AND_NEW"].includes(x.teaching_stage)),indepCorrect=indep.filter(x=>x.isCorrect).length;
    const old=lessonStatus(current.lesson.id);state.lessonState[current.lesson.id]={status:"COMPLETED",score,scoredCount:total,independentCorrect:indepCorrect,independentCount:indep.length,selfReportedNoHelpCount:scored.filter(x=>x.self_report_no_help===true).length,pendingExplanationCount:pending,attempts:(old.attempts||0)+1,completedAt:now(),trackBProgress:trackBProgressFromScore(score),memoryStrength:"FRAGILE",instruction_exposure_status:"PRIOR_INSTRUCTION"};
    current.session.status="COMPLETED";current.session.completedAt=now();current.session.draft=null;upsertSessionRecord(current.session);state.activeSession=null;
    scheduleReviews(current.lesson.id,current.session.subject);
    if(!state.backup)state.backup={lastExportAttemptedAt:null,pendingAfterLesson:false};
    state.backup.pendingAfterLesson=true;
    if(!await save("finish lesson"))return;
    if(window.LEVEL_UP_REPAIR){
      const lesson=current.lesson,subject=current.session.subject;
      document.getElementById("app").innerHTML=shell(`<div class="card"><h2>${score!==null&&score<67?"Let's go back over this":"Your practice is saved"}</h2><p>${correct} of ${total} scored questions correct.</p><p>${score!==null&&score<67?"Open the example again. Change one thing in the model and explain what happens.":"Explain one idea in your own words. Use it again later to see what sticks."}</p><p>${pending?"Your explanation is saved for an adult to review.":""}</p><button class="btn primary" onclick="window.MLUL.reteachLesson('${escapeHTML(lesson.id)}','${escapeHTML(subject)}')">Go back over this</button><button class="btn" onclick="location.hash='dashboard'">Go to Today</button></div>${classworkHandoff(lesson.id)}`);renderSaveStatus();current=null;return;
    }
    document.getElementById("app").innerHTML=shell(`<div class="card center"><span class="pill good">Lesson complete</span><h2 style="margin-top:12px">${current.lesson.title}</h2><div class="big">${correct}/${total}</div><p class="muted">Immediate Track B check</p><p class="small">Independent items: <strong>${indep.length?indepCorrect+"/"+indep.length:"none"}</strong> · Supported items (guided or less help) are included in the total above but are not independent evidence.</p><p class="small">${pending?pending+" explanation saved for parent or teacher review; excluded from this score.":""}</p><div class="callout"><strong>This is not mastery and does not write a canonical lifecycle state.</strong> Track B immediate-check result: ${trackBProgressFromScore(score)}. Memory remains FRAGILE until delayed retrieval shows it sticks.</div><div class="callout warn" style="margin-top:14px"><strong>Portable backup due now.</strong> Download the learner backup before ending this local-only pilot session.</div><div class="row" style="justify-content:center"><button class="btn primary" onclick="window.MLUL.exportBackup()">Download backup now</button><button class="btn" onclick="location.hash='track-b'">Back to Track B</button></div></div>`);renderSaveStatus();current=null;
  }

  function scheduleReviews(skillId,subject){
    if(lessonById(skillId)?.practiceOnly)return;
    const existing=state.reviewSchedule.filter(x=>x.skillId===skillId);if(existing.length)return;
    [2,7,21].forEach(days=>{const d=new Date();d.setDate(d.getDate()+days);state.reviewSchedule.push({id:`rev_${Date.now()}_${days}`,skillId,subject,dueAt:d.toISOString(),window:`Day ${days}`,completed:false,sourceTrack:"B",evidence_class:"INFORMAL_TRACK_B",instruction_exposure_status:"PRIOR_INSTRUCTION"})});
  }


  function reviewById(id){return state.reviewSchedule.find(x=>x.id===id)||null}
  function reviewIsDue(review){return !!(review && !review.completed && new Date(review.dueAt)<=new Date())}
  function reviewOutcomeFromScore(score){if(score===100)return"RETRIEVAL_STRONG";if(score>=67)return"RETRIEVAL_PARTIAL";return"RETRIEVAL_WEAK"}
  function memoryStrengthForReview(windowLabel,score,transferCorrect){
    if(score<67)return"FRAGILE";
    if(score<100)return"BUILDING";
    if(windowLabel==="Day 2")return"BUILDING";
    if(windowLabel==="Day 7")return"STABLE";
    if(windowLabel==="Day 21")return transferCorrect?"FLEXIBLE":"STABLE";
    return"BUILDING";
  }
  function assistanceOptions(selected=null){
    const labels={INDEPENDENT:"Independent",CLARIFIED:"Directions clarified",HINTED:"Hinted",GUIDED:"Guided",TAUGHT:"Taught during item",PARENT_ASSISTED:"Parent assisted"};
    return `<option value="" ${selected?"":"selected"}>Not recorded</option>`+ASSISTANCE_LEVELS.map(v=>`<option value="${v}" ${v===selected?"selected":""}>${labels[v]}</option>`).join("");
  }

  // A review item whose prompt Michael has already seen for this skill (in the lesson or an earlier review, before this review
  // started) is practice evidence, not retention evidence, and can never count as transfer.
  function reviewSeenPrompts(skillId,beforeIso){
    const before=new Date(beforeIso||now()).getTime();const key=t=>String(t??"").trim().toLowerCase().replace(/\s+/g," ");
    const seen=new Set((lessonById(skillId)?.checks||[]).map(q=>key(q.q)));
    for(const e of state.evidence||[])if(e.prompt&&new Date(e.createdAt).getTime()<before)seen.add(key(e.prompt));
    return {has:t=>seen.has(key(t))};
  }
  function buildReviewItems(review,session){
    if(session.reviewItemsSnapshot)return JSON.parse(JSON.stringify(session.reviewItemsSnapshot));
    const seen=reviewSeenPrompts(review.skillId,session.startedAt);
    return REVIEW_ENGINE.generateReview(review.skillId,review.window,review.id,{legacyWeight:!session.reviewContentVersion}).map(q=>{const previouslySeen=seen.has(q.q);return {...q,previouslySeen,transfer:q.transfer===true&&!previouslySeen}});
  }

  async function startReview(reviewId){
    if(!evidenceSessionAllowed())return;
    if(!studentRuntimeAllowed()){blockStudentRuntime();return}
    if(recoverableSession()){alert("A session is already preserved. Resume it or end it before starting another review.");return}
    const review=reviewById(reviewId);if(!review){alert("Review not found.");return}
    if(!reviewIsDue(review)){alert("This review is not due yet or is already completed.");return}
    if(!REVIEW_ENGINE){alert("The fresh review engine is not available.");return}
    const lesson=lessonById(review.skillId);if(!lesson)return;
    const ok=await persistenceHealthCheck();renderSaveStatus();if(!ok){alert("The app cannot verify persistence, so the review will not start.");return}
    const session={id:`review_sess_${Date.now()}`,mode:"REVIEW",track:"B",subject:review.subject,lessonId:review.skillId,reviewId:review.id,reviewWindow:review.window,startedAt:now(),phase:"RETRIEVAL",instructionDelivered:false,itemIndex:0,responses:[],access_policy:{allowed_access_conditions:[...ACCESS_CONDITIONS],extra_processing_available:true,parent_verbatim_available:true},status:"ACTIVE",draft:null};
    session.reviewContentVersion="2026-11-27-r3";const reviewItems=buildReviewItems(review,session);session.reviewItemsSnapshot=JSON.parse(JSON.stringify(reviewItems));
    state.activeSession=session;upsertSessionRecord(session);if(!await save("start review"))return;
    current={lesson,session,review,reviewItems};renderReviewQuestion();
  }

  function renderReviewQuestion(){
    const q=current.reviewItems[current.session.itemIndex];
    const input=q.choices?q.choices.map((x,i)=>`<label class="choice"><input type="radio" name="answer" value="${i}"><span>${escapeHTML(x)}</span></label>`).join(''):'<input type="text" id="freeAnswer" placeholder="Type your answer. I do not know is allowed.">';
    const legacyAccess=window.LEVEL_UP_REPAIR?'':`<label>How was this question accessed?</label><select id="itemAccessCondition">${accessOptions(null)}</select><label>Assistance on this item</label><select id="itemAssistanceLevel">${assistanceOptions(current.session.draft?.assistance_level||null)}</select>`;
    document.getElementById('app').innerHTML=shell(`<div id="studentLesson" class="card"><span class="pill info">${escapeHTML(current.review.window)}</span><h2>Try what you remember ${current.session.itemIndex+1} of ${current.reviewItems.length}</h2><p>Try without notes. You will see explanations after the last question.</p><div class="question">${escapeHTML(q.q)}</div><div class="choices">${input}</div>${legacyAccess}<label class="homework-check"><input type="checkbox" id="selfReportNoHelp">I did this without help (my own report).</label><div class="row"><label><input type="radio" name="confidence" value="sure">Sure</label><label><input type="radio" name="confidence" value="kinda">Kinda sure</label><label><input type="radio" name="confidence" value="guess">Guessing</label></div><div class="row"><button class="btn primary" onclick="window.MLUL.submitReviewAnswer()">Submit answer</button><button class="btn" onclick="window.MLUL.manualSave()">Save</button><button class="btn" onclick="window.MLUL.saveAndExit()">Save & Exit</button></div></div>`);
    renderSaveStatus();restoreDraftToUI();bindDraftAutosave();
  }

  function readReviewQuestion(){
    const q=current.reviewItems[current.session.itemIndex];current.session.questionAccess={...(current.session.questionAccess||{}),[current.session.itemIndex]:{access_condition:"SYSTEM_READ_ALOUD",access_condition_source:"OBSERVED"}};const selector=document.getElementById("itemAccessCondition");if(selector){selector.value="SYSTEM_READ_ALOUD";markAccessObserved(selector)}
    speak(q.q+(q.choices?" Choices. "+q.choices.join(". "):""));clearTimeout(draftSaveTimer);captureDraftFromUI();void save("review read-aloud access");
  }

  async function submitReviewAnswer(){
    const q=current.reviewItems[current.session.itemIndex];let raw="",correct=false;
    if(q.choices){const chosen=document.querySelector("input[name=answer]:checked");if(!chosen){alert("Choose your answer first.");return}const idx=Number(chosen.value);raw=q.choices[idx];correct=idx===q.answer}
    else{const el=document.getElementById("freeAnswer");raw=el.value.trim();if(!raw){alert("Type your answer. 'I don't know' is allowed.");return}correct=answersMatch(raw,q.free)}
    const confidence=document.querySelector("input[name=confidence]:checked")?.value||"not_recorded";
    const accessSelector=document.getElementById("itemAccessCondition");const accessCondition=validAccessCondition(accessSelector?.value??current.session.questionAccess?.[current.session.itemIndex]?.access_condition);const accessConditionSource=accessSelector?accessSourceFor(accessSelector,accessCondition):(current.session.questionAccess?.[current.session.itemIndex]?.access_condition_source||"UNRECORDED");
    const assistanceSelector=document.getElementById("itemAssistanceLevel");const assistance=ASSISTANCE_LEVELS.includes(assistanceSelector?.value)?assistanceSelector.value:null;
    const ev={id:`review_ev_${current.session.id}_${current.session.itemIndex}`,createdAt:now(),studentId:"michael",track:"B",evidence_class:"INFORMAL_TRACK_B",instruction_exposure_status:"PRIOR_INSTRUCTION",evidenceType:"DELAYED_RETRIEVAL",subject:current.session.subject,skillId:current.review.skillId,itemId:q.id,prompt:q.q,rawResponse:raw,isCorrect:correct,confidence,self_report_no_help:document.getElementById("selfReportNoHelp")?.checked===true,self_report_source:document.getElementById("selfReportNoHelp")?.checked===true?"STUDENT_SELF_REPORT":null,assistance_condition_source:assistance?"USER_RECORDED":"UNRECORDED",question_content_version:q.contentVersion||null,question_choices:q.choices?[...q.choices]:null,review_window:current.review.window,transfer:q.transfer===true,previously_seen:q.previouslySeen===true,evidence_role:(q.previouslySeen===true||assistance!=="INDEPENDENT")?"PRACTICE":"RETENTION",assistance_level:assistance,access_condition:accessCondition,access_condition_source:accessConditionSource,access_observation:{access_condition:accessCondition,access_condition_source:accessConditionSource,extra_processing_available:true,parent_verbatim_available:true},interpretation:correct?"delayed retrieval correct":"delayed retrieval miss"};
    pushEvidenceOnce(ev);pushSessionResponseOnce(current.session,ev);current.session.draft=null;state.activeSession=current.session;upsertSessionRecord(current.session);if(!await save("review answer"))return;
    current.session.itemIndex++;
    if(current.session.itemIndex<current.reviewItems.length){state.activeSession=current.session;upsertSessionRecord(current.session);if(!await save("review next question"))return;renderReviewQuestion();return}
    await finishReview();
  }

  async function finishReview(){
    // Same thresholds as before. A correct answer counts toward retention only if the item was new to Michael and he answered it
    // independently; repeated or assisted answers are kept as practice evidence and count as not yet shown.
    const responses=current.session.responses;const correct=responses.filter(x=>x.isCorrect).length;const total=responses.length;const rawScore=Math.round(correct/total*100);
    const retention=x=>x.isCorrect===true&&x.previously_seen!==true&&x.assistance_level==="INDEPENDENT";
    const score=Math.round(responses.filter(retention).length/total*100);
    const transferResponses=responses.filter(x=>x.transfer&&x.previously_seen!==true);const transferCorrect=transferResponses.length>0&&transferResponses.every(retention);
    const review=reviewById(current.review.id);review.completed=true;review.completedAt=now();review.score=score;review.rawScore=rawScore;review.practiceOnlyCount=responses.filter(x=>x.evidence_role==="PRACTICE").length;review.outcome=reviewOutcomeFromScore(score);review.transferCorrect=transferCorrect;
    const lessonState=state.lessonState[current.review.skillId]||{};
    const eligible=responses.filter(x=>x.previously_seen!==true&&x.assistance_level==="INDEPENDENT");
    // When nothing in the review was new, independent evidence, memory strength stays where it was.
    if(eligible.length){lessonState.memoryStrength=memoryStrengthForReview(review.window,score,transferCorrect)}else{review.outcome="PRACTICE_ONLY";lessonState.memoryStrength=lessonState.memoryStrength||"FRAGILE"}lessonState.lastReviewAt=review.completedAt;lessonState.lastReviewWindow=review.window;lessonState.trackBReviewOutcome=review.outcome;state.lessonState[current.review.skillId]=lessonState;
    current.session.status="COMPLETED";current.session.completedAt=now();current.session.draft=null;upsertSessionRecord(current.session);state.activeSession=null;if(!await save("finish review"))return;
    const corrections=current.reviewItems.map((q,i)=>{const r=responses[i];const expected=q.choices?q.choices[q.answer]:q.free;return `<div class="teacher"><strong>${r?.isCorrect?"✓":"Review"} ${escapeHTML(q.q)}</strong><p class="small">Michael: ${escapeHTML(r?.rawResponse||"")}</p><p class="small muted">Answer: ${escapeHTML(expected)}${q.why?` · ${escapeHTML(q.why)}`:""}</p></div>`}).join("");
    if(window.LEVEL_UP_REPAIR){document.getElementById("app").innerHTML=shell(`<div class="card"><h2>Your review is saved</h2><p>${correct} of ${total} scored questions correct.</p><p>Read the explanations below. Try the idea again another day.</p>${corrections.replaceAll("Michael:","Your answer:")}<button class="btn primary" onclick="location.hash='dashboard'">Go to Today</button></div>`);renderSaveStatus();current=null;return;}
    document.getElementById("app").innerHTML=shell(`<div class="card"><span class="pill good">${review.window} retrieval complete</span><h2 style="margin-top:12px">${current.lesson.title}</h2><div class="big">${correct}/${total}</div><p class="muted">${review.outcome} · Memory: ${lessonState.memoryStrength}</p>${review.practiceOnlyCount?`<p class="small muted">${review.practiceOnlyCount} answer${review.practiceOnlyCount===1?" was":"s were"} practice only (seen before or answered with help), so ${review.practiceOnlyCount===1?"it does":"they do"} not count toward memory strength.</p>`:""}<div class="callout"><strong>Still not a mastery declaration.</strong> Delayed retrieval updates memory evidence only. Track A owns canonical mastery transitions.</div><div class="spacer"></div>${corrections}<div class="row"><button class="btn primary" onclick="location.hash='reviews'">Back to Review Queue</button></div></div>`);renderSaveStatus();current=null;
  }

  function formatStudyMs(ms){
    if(!Number.isFinite(ms))return "—";
    const sec=Math.max(0,Math.round(ms/1000));
    if(sec<60)return sec+" sec";
    const min=Math.floor(sec/60);const rest=sec%60;
    return min+"m "+rest+"s";
  }

  function studyResultsSection(){
    const questId=SCHOOL_PLAN?.QUEST_ID;
    if(!questId)return "";
    const quest=state.studyQuests?.[questId]||null;
    const progress=quest?.progress||null;
    const worlds=progress?.completed?Object.values(progress.completed).filter(x=>x===true).length:0;
    const sessions=(state.studySessions||[]).filter(x=>x.questId===questId);
    const reconstructed=sessions.some(x=>x.status==="RECONSTRUCTED");
    const liveSessions=sessions.filter(x=>x.status!=="RECONSTRUCTED");
    const metBefore=new Set();
    const items=[];
    for(const x of liveSessions.slice().sort((a,b)=>String(a.startedAt).localeCompare(String(b.startedAt)))){
      const rows=(x.items||[]).map(item=>({...item,worldId:x.worldId,sessionId:x.id,replay:metBefore.has(item.itemId)}));
      rows.forEach(r=>metBefore.add(r.itemId));items.push(...rows);
    }
    const replays=items.filter(x=>x.replay).length;
    const firstTryKnown=items.filter(x=>!x.replay&&typeof x.firstAnswerCorrect==="boolean");
    const firstTryCorrect=firstTryKnown.filter(x=>x.firstAnswerCorrect===true).length;
    const retries=items.filter(x=>Number.isInteger(x.attemptCount)&&x.attemptCount>1).length;
    const firstTimes=items.map(x=>x.firstResponseMs).filter(Number.isFinite);
    const avgFirst=firstTimes.length?Math.round(firstTimes.reduce((a,b)=>a+b,0)/firstTimes.length):null;
    const readAloud=items.reduce((n,x)=>n+(Number.isInteger(x.readAloudCount)?x.readAloudCount:0),0);
    const hints=items.reduce((n,x)=>n+(Number.isInteger(x.hintCount)?x.hintCount:0),0);
    const rows=items.slice().reverse().slice(0,30).map(x=>{
      const first=typeof x.firstAnswerCorrect==="boolean"?(x.replay?(x.firstAnswerCorrect?"Replay: correct (seen before)":"Replay: needed retry"):(x.firstAnswerCorrect?"✓ First try":"Needed retry")):(x.selfReported?"Self-check":"—");
      const attempts=Number.isInteger(x.attemptCount)?x.attemptCount:"—";
      return `<tr><td>${escapeHTML(x.worldId||"—")}</td><td>${escapeHTML(x.label||x.itemId)}</td><td>${escapeHTML(first)}</td><td>${attempts}</td><td>${formatStudyMs(x.firstResponseMs)}</td><td>${formatStudyMs(x.totalResponseMs)}</td><td>${x.readAloudCount||0}</td><td>${x.hintCount||0}</td></tr>`;
    }).join("");

    return `<div class="card c12"><div class="row between"><div><h3>School Quest study results</h3><p class="small muted">Study analytics show how Michael worked through practice. They are not formal diagnostic evidence.</p></div><span class="pill info">${worlds}/5 worlds cleared</span></div>
      ${reconstructed?`<div class="callout warn small"><strong>Earlier progress preserved.</strong> Michael's pre-tracking completions were carried forward from the original game record. We know what he completed, but the old build did not record first-try accuracy, attempts, or response time, so those values are intentionally left unknown.</div>`:""}
      <div class="grid">
        <div class="card c4"><div class="kpi"><div class="t">First-try correct</div><div class="n">${firstTryKnown.length?firstTryCorrect+"/"+firstTryKnown.length:"—"}</div></div></div>
        <div class="card c4"><div class="kpi"><div class="t">Questions needing retry</div><div class="n">${items.length?retries:"—"}</div></div></div>
        <div class="card c4"><div class="kpi"><div class="t">Average first response</div><div class="n">${avgFirst==null?"—":formatStudyMs(avgFirst)}</div></div></div>
      </div>
      <p class="tiny muted">Read-aloud uses: ${readAloud} · Hint opens: ${hints} · Replayed questions: ${replays} (seen in an earlier session, so excluded from first-try counts) · Detailed tracking begins with Patch O.2.5b.</p><p class="tiny muted">Game progress, XP, badges, and cleared worlds show practice completed. They are never mastery evidence.</p>
      ${rows?`<div class="tablewrap"><table><thead><tr><th>World</th><th>Question / target</th><th>First response</th><th>Attempts</th><th>First response time</th><th>Total time</th><th>Read aloud</th><th>Hints</th></tr></thead><tbody>${rows}</tbody></table></div>`:`<p class="muted small">No detailed post-upgrade study attempts yet.</p>`}
    </div>`;
  }

  function scienceExplanationSection(){
    const rows=state.evidence.filter(e=>e.requires_review).slice(-20).reverse();
    if(!rows.length)return "";
    return '<section class="card c12"><h3>Explanations and writing to review</h3><p class="small muted">These responses are preserved verbatim. They have not been automatically marked correct or incorrect and are excluded from immediate scores.</p>'+rows.map(e=>'<details><summary>'+escapeHTML(lessonById(e.skillId)?.title||e.skillId)+'</summary><p><strong>Prompt:</strong> '+escapeHTML(e.prompt)+'</p><p><strong>Response:</strong> '+escapeHTML(e.rawResponse)+'</p><ul>'+(e.review_rubric||[]).map(x=>'<li>'+escapeHTML(x)+'</li>').join("")+'</ul></details>').join("")+'</section>';
  }

  function scienceCurriculumSection(){
    if(!SCIENCE_CURRICULUM)return "";
    const coverage=SCIENCE_CURRICULUM.standardsCoverage();
    const totalTargets=SCIENCE_CURRICULUM.allTargets().length;
    const existingIds=new Set(CONTENT.science.map(x=>x.id));
    const mappedExisting=Object.keys(SCIENCE_CURRICULUM.legacyAlignment||{}).filter(id=>existingIds.has(id)).length;
    const units=SCIENCE_CURRICULUM.units.map(unit=>{
      const modes=[...new Set(unit.targets.flatMap(t=>t.modes||[]))];
      return `<div class="card c6"><div class="row between"><div><span class="pill info">${escapeHTML(unit.standard)}</span><h3 style="margin-top:8px">${escapeHTML(unit.title)}</h3></div><span class="badge">${unit.targets.length} targets</span></div><p class="small muted">${escapeHTML(unit.coreElements.join(" · "))}</p><p class="tiny muted">Performance: ${escapeHTML(modes.join(" · "))}</p></div>`;
    }).join("");
    return `<div class="card c12"><div class="row between"><div><h3>Full Physical Science curriculum</h3><p class="small muted">Georgia Grade 8 S8P1-S8P5 is now the permanent curriculum spine. Michael's existing Energy/Heat lessons are preserved and mapped into it rather than replaced.</p></div><span class="pill good">${coverage.missing.length===0?"23/23 standards elements mapped":"Coverage needs review"}</span></div>
      <div class="grid">
        <div class="card c4"><div class="kpi"><div class="t">Core teachable targets</div><div class="n">${totalTargets}</div></div></div>
        <div class="card c4"><div class="kpi"><div class="t">Curriculum units</div><div class="n">${SCIENCE_CURRICULUM.units.length}</div></div></div>
        <div class="card c4"><div class="kpi"><div class="t">Existing science lessons preserved</div><div class="n">${mappedExisting}/${CONTENT.science.length}</div></div></div>
      </div>
      <div class="grid">${units}</div>
      <div class="callout small"><strong>Teaching rule:</strong> every curriculum target will use ${escapeHTML(SCIENCE_CURRICULUM.teachingCycle.join(" → "))}. Performance is tracked separately across vocabulary, concepts, models, data/graphs, investigations, explanations, evidence-based arguments, and calculation/application where appropriate.</div>
    </div>`;
  }

  function scienceGapSessionRecord(session){
    if(!session)return;
    state.scienceGapSessions=state.scienceGapSessions||[];
    const copy=JSON.parse(JSON.stringify(session));
    const i=state.scienceGapSessions.findIndex(x=>x.id===session.id);
    if(i>=0)state.scienceGapSessions[i]=copy;else state.scienceGapSessions.push(copy);
  }

  function scienceGapEvidence(session,item,phase,{rawResponse,isCorrect,choiceIndex=null,confidence=null,explanationRaw="",supportCondition="NONE_COLD",latencyMs=null}={}){
    const id=`${session.id}_${item.id}_${phase}_${session.responses.filter(x=>x.itemId===item.id&&x.phase===phase).length+1}`;
    const ev={
      id,createdAt:now(),track:"SCIENCE_GAP",subject:"Physical Science",skillId:item.targetId,
      standard:item.standard,scienceDomain:item.domain,rawResponse:String(rawResponse??""),
      selectedChoiceIndex:choiceIndex,isCorrect:isCorrect===true,explanationRaw:String(explanationRaw||""),
      confidence:confidence||null,evidence_class:"FORMAL_CONTROLLED",interaction_purpose:phase,
      instruction_exposure_status:phase==="COLD_BASELINE"?"COLD_BASELINE":(phase==="CONTROLLED_PROBE"?"COLD_BASELINE_PROBE":"POST_TEACH_TRANSFER"),
      // Transfer follows Level-Up teaching, so it is never a cold response. "Cold" here means no recorded Level-Up instruction; classroom instruction is not tracked by the app.
      prior_instruction:phase==="TRANSFER",cold_scope:phase==="TRANSFER"?null:"NO_RECORDED_LEVEL_UP_INSTRUCTION",school_instruction_status:"NOT_RECORDED",assistance_level:phase==="COLD_BASELINE"?"INDEPENDENT":phase==="CONTROLLED_PROBE"?"CLARIFIED":"TAUGHT",
      support_condition:supportCondition,access_condition:"SELF_READ_SILENT",access_condition_source:"PROTOCOL_ASSIGNED",
      fresh:true,reliable:true,responseLatencyMs:Number.isFinite(latencyMs)?latencyMs:null,gapHints:item.gapHints||[]
    };
    pushEvidenceOnce(ev,session);
    session.responses.push({evidenceId:id,itemId:item.id,targetId:item.targetId,phase,rawResponse:String(rawResponse??""),choiceIndex,isCorrect:isCorrect===true,confidence:confidence||null,explanationRaw:String(explanationRaw||""),supportCondition,latencyMs:Number.isFinite(latencyMs)?latencyMs:null,createdAt:ev.createdAt});
    return ev;
  }

  function scienceGapPriorInstruction(item){
    const lessons=allLessons().filter(l=>(l.targetIds||SCIENCE_CURRICULUM?.legacyAlignment?.[l.id]||[]).includes(item.targetId));
    const ids=new Set([item.targetId,...lessons.map(l=>l.id)]);
    return (state.schoolExposures||[]).some(e=>e.targetId===item.targetId&&e.instruction_exposure_status==="PRIOR_INSTRUCTION")||state.evidence.some(e=>ids.has(e.skillId)&&e.instruction_exposure_status==="PRIOR_INSTRUCTION")||(state.sessions||[]).some(s=>ids.has(s.lessonId)&&s.instructionDelivered);
  }
  function scienceGapEligibleItems(){return SCIENCE_GAP.coldEligible().filter(item=>!scienceGapPriorInstruction(item));}

  function scienceGapCurrentItem(session=state.scienceGapActiveSession){
    if(!SCIENCE_GAP||!session)return null;
    const ids=session.coldItemIds||scienceGapEligibleItems().map(x=>x.id);
    return SCIENCE_GAP.item(ids[session.itemIndex])||null;
  }

  async function startScienceGap(){
    if(!SCIENCE_GAP){alert("Science Gap Diagnostic is not loaded.");return}
    if(!studentRuntimeAllowed()){alert(runtimeBlockMessage());return}
    if(!evidenceSessionAllowed())return;
    if(state.scienceGapActiveSession && state.scienceGapActiveSession.status==="ACTIVE"){location.hash="science-gap";return}
    if(recoverableSession()){alert("Resume or end the preserved teaching session before starting a controlled diagnostic.");return;}
    const eligible=scienceGapEligibleItems();
    if(!eligible.length){alert("No untouched items remain in this bank. Taught targets need prior-instruction checks, not a cold baseline.");return;}
    const nowIso=now();
    const session={
      id:`science_gap_${Date.now()}`,mode:"SCIENCE_GAP",status:"ACTIVE",stage:"COLD_BASELINE",
      itemIndex:0,startedAt:nowIso,questionStartedAt:nowIso,responses:[],
      coldItemIds:eligible.map(x=>x.id),protocolVersion:SCIENCE_GAP.version,
      source:"LEVEL_UP_APP",priorInstructionExcluded:["SCI.G8.WAVES","SCI.EXT.DOPPLER",...SCIENCE_GAP.coldEligible().filter(x=>scienceGapPriorInstruction(x)).map(x=>x.targetId)]
    };
    state.scienceGapActiveSession=session;scienceGapSessionRecord(session);
    if(!await save("start science gap diagnostic"))return;
    location.hash="science-gap";render();
  }

  function scienceGapChoiceBlock(name,choices){
    return `<div class="stack">${choices.map((x,i)=>`<label class="choice"><input type="radio" name="${name}" value="${i}"> <span>${escapeHTML(x)}</span></label>`).join("")}</div>`;
  }

  function scienceGapActiveView(session,item){
    const done=session.itemIndex,total=(session.coldItemIds||scienceGapEligibleItems()).length,pct=Math.round((done/total)*100);
    if(session.stage==="COLD_BASELINE"){
      return `<div class="card c12"><div class="row between"><div><span class="pill info">Cold baseline</span><h2 style="margin-top:8px">Science Gap Diagnostic</h2></div><span class="badge">${done+1} / ${total}</span></div>
        <p class="muted small"><strong>No help on this part.</strong> No hints, reteaching, simplified wording, or read-aloud. We need to see what Michael can do independently first.</p>
        <div class="progress"><div style="width:${pct}%"></div></div><h3>${escapeHTML(item.prompt)}</h3>
        ${scienceGapChoiceBlock("scienceGapChoice",item.choices)}
        <label class="label" style="margin-top:16px">Why did you choose that answer?</label>
        <textarea id="scienceGapExplain" rows="3" placeholder="Explain it in your own words."></textarea>
        <label class="label">How sure are you?</label>
        <select id="scienceGapConfidence"><option value="LOW">Not sure</option><option value="MEDIUM" selected>Kind of sure</option><option value="HIGH">Very sure</option></select>
        <div class="row" style="margin-top:16px"><button class="btn primary" onclick="window.MLUL.submitScienceGapCold()">Submit answer</button></div></div>`;
    }
    if(session.stage==="CONTROLLED_PROBE"){
      return `<div class="card c12"><span class="pill warn">Controlled probe</span><h2>Same science idea, one change</h2>
        <p class="muted small">The wording has been simplified. Nothing is being taught yet. This tests whether language load changes performance.</p>
        <h3>${escapeHTML(item.simplifiedPrompt)}</h3>${scienceGapChoiceBlock("scienceGapProbeChoice",item.simplifiedChoices)}
        <label class="label" style="margin-top:16px">Explain the relationship in your own words</label>
        <textarea id="scienceGapProbeExplain" rows="3" placeholder="${escapeHTML(item.relationshipPrompt)}"></textarea>
        <div class="row" style="margin-top:16px"><button class="btn primary" onclick="window.MLUL.submitScienceGapProbe()">Submit probe</button></div></div>`;
    }
    if(session.stage==="TEACH"){
      return `<div class="card c12"><span class="pill good">Teach</span><h2>Fill the gap</h2><div class="callout"><strong>${escapeHTML(item.domain)}:</strong> ${escapeHTML(item.teach)}</div>
        <p class="small muted">Teaching is stored separately from the cold baseline. The next question measures transfer after instruction.</p>
        <button class="btn primary" onclick="window.MLUL.beginScienceGapTransfer()">I understand — test it a new way</button></div>`;
    }
    if(session.stage==="TRANSFER"){
      return `<div class="card c12"><span class="pill info">Transfer check</span><h2>New example</h2><p class="muted small">Use the idea you just learned in a different situation.</p>
        <h3>${escapeHTML(item.transferPrompt)}</h3>${scienceGapChoiceBlock("scienceGapTransferChoice",item.transferChoices)}
        <div class="row" style="margin-top:16px"><button class="btn primary" onclick="window.MLUL.submitScienceGapTransfer()">Submit transfer</button></div></div>`;
    }
    return `<div class="card"><p>Science Gap session is waiting for the next step.</p></div>`;
  }

  function scienceGapCompletedSummary(session){
    const cold=session.responses.filter(x=>x.phase==="COLD_BASELINE"),probes=session.responses.filter(x=>x.phase==="CONTROLLED_PROBE"),transfer=session.responses.filter(x=>x.phase==="TRANSFER");
    const coldCorrect=cold.filter(x=>x.isCorrect).length;
    const languageSignal=probes.filter(p=>{const base=cold.find(c=>c.itemId===p.itemId);return base&&!base.isCorrect&&p.isCorrect}).length;
    return {coldCount:cold.length,coldCorrect,languageSignal,transferCount:transfer.length,transferRecovered:transfer.filter(x=>x.isCorrect).length};
  }

  function scienceGapParentSection(){
    const completed=(state.scienceGapSessions||[]).filter(x=>x.status==="COMPLETED");
    if(!completed.length)return `<div class="card c12"><h3>Science Gap data</h3><p class="small muted">No completed Science Gap Diagnostic yet.</p><button class="btn" onclick="location.hash='science-gap'">Open Science Gap</button></div>`;
    const latest=completed[completed.length-1],s=scienceGapCompletedSummary(latest);
    const rows=latest.responses.filter(x=>x.phase==="COLD_BASELINE").map(r=>{
      const item=SCIENCE_GAP?.item(r.itemId),probe=latest.responses.find(x=>x.itemId===r.itemId&&x.phase==="CONTROLLED_PROBE"),transfer=latest.responses.find(x=>x.itemId===r.itemId&&x.phase==="TRANSFER");
      return `<tr><td>${escapeHTML(item?.domain||r.itemId)}</td><td>${r.isCorrect?"✓":"Needs work"}</td><td>${probe?(probe.isCorrect?"Improved":"Still missed"):"Not needed"}</td><td>${transfer?(transfer.isCorrect?"Transferred":"Needs reteach"):"—"}</td><td>${r.latencyMs==null?"—":Math.round(r.latencyMs/1000)+"s"}</td></tr>`;
    }).join("");
    return `<div class="card c12"><div class="row between"><div><h3>Science Gap data</h3><p class="small muted">Latest completed controlled session · ${fmt(latest.completedAt)}</p></div><button class="btn" onclick="window.MLUL.exportScienceGapCSV()">Export school data CSV</button></div>
      <div class="grid"><div class="card c3"><div class="kpi"><div class="t">Cold baseline</div><div class="n">${s.coldCorrect}/${s.coldCount}</div></div></div><div class="card c3"><div class="kpi"><div class="t">Language-access signals</div><div class="n">${s.languageSignal}</div></div></div><div class="card c3"><div class="kpi"><div class="t">Transfer after teaching</div><div class="n">${s.transferRecovered}/${s.transferCount}</div></div></div><div class="card c3"><div class="kpi"><div class="t">Retention checks</div><div class="n">${(state.scienceGapRetention||[]).filter(x=>!x.completed).length}</div></div></div></div>
      <div class="tablewrap"><table><thead><tr><th>Domain</th><th>Cold</th><th>Simplified language</th><th>Transfer</th><th>Cold response time</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="tiny muted">Interpretation rule: improvement after simplified wording is a language-access signal, not proof of a fixed learning style. Transfer is stored separately from baseline.</p></div>`;
  }

  function scienceGapRetentionView(active){
    const item=SCIENCE_GAP?.item(active?.itemId);
    if(!item)return shell('<div class="card"><p>Retention item unavailable.</p></div>');
    return shell('<div class="grid"><div class="card c12"><span class="pill info">Delayed retention · '+escapeHTML(active.window||"DAY_2")+'</span><h2>Do you still know it?</h2><p class="muted small"><strong>No reteaching first.</strong> This fresh question checks whether the science idea was retained.</p><h3>'+escapeHTML(item.retentionPrompt)+'</h3>'+scienceGapChoiceBlock("scienceGapRetentionChoice",item.retentionChoices)+'<div class="row" style="margin-top:16px"><button class="btn primary" onclick="window.MLUL.submitScienceGapRetention()">Submit retention check</button></div></div></div>');
  }

  async function startNextScienceGapRetention(){
    const record=(state.scienceGapRetention||[]).find(x=>!x.completed&&new Date(x.dueAt)<=new Date());
    if(!record){alert("No Science Gap retention check is due yet.");return}
    state.scienceGapActiveRetention={...record,startedAt:now(),questionStartedAt:now()};
    await save("start science gap retention");render();
  }

  async function submitScienceGapRetention(){
    const active=state.scienceGapActiveRetention;if(!active)return;
    const item=SCIENCE_GAP?.item(active.itemId);if(!item)return;
    const chosen=document.querySelector('input[name="scienceGapRetentionChoice"]:checked');if(!chosen){alert("Choose an answer first.");return}
    const choiceIndex=Number(chosen.value),isCorrect=SCIENCE_GAP.checkChoice(item.id,choiceIndex,"DELAYED_RETENTION");
    const latency=Math.max(0,Date.now()-Date.parse(active.questionStartedAt||active.startedAt||now()));
    const pseudoSession={id:active.id,mode:"SCIENCE_GAP_RETENTION",responses:[],skillId:item.targetId,attemptNumber:1};
    const ev={id:active.id+"_evidence",createdAt:now(),track:"SCIENCE_GAP",subject:"Physical Science",skillId:item.targetId,standard:item.standard,scienceDomain:item.domain,rawResponse:item.retentionChoices[choiceIndex],selectedChoiceIndex:choiceIndex,isCorrect,evidence_class:"FORMAL_CONTROLLED",interaction_purpose:"DELAYED_RETENTION",instruction_exposure_status:"POST_TEACH_DELAYED_RETENTION",prior_instruction:true,assistance_level:"INDEPENDENT",support_condition:"NONE_DELAYED_RETRIEVAL",access_condition:"SELF_READ_SILENT",access_condition_source:"PROTOCOL_ASSIGNED",fresh:true,reliable:true,responseLatencyMs:latency,retentionWindow:active.window};
    pushEvidenceOnce(ev,pseudoSession);
    const rec=(state.scienceGapRetention||[]).find(x=>x.id===active.id);
    if(rec){rec.completed=true;rec.completedAt=ev.createdAt;rec.isCorrect=isCorrect;rec.evidenceId=ev.id}
    state.scienceGapActiveRetention=null;await save("science gap delayed retention");render();
  }

  function scienceGapView(){
    if(!SCIENCE_GAP)return shell(`<div class="card"><h2>Science Gap Diagnostic</h2><p class="muted">Diagnostic module did not load.</p></div>`);
    const activeRetention=state.scienceGapActiveRetention;if(activeRetention)return scienceGapRetentionView(activeRetention);
    const session=state.scienceGapActiveSession;
    if(session?.status==="ACTIVE"){const item=scienceGapCurrentItem(session);if(item)return shell(`<div class="grid">${scienceGapActiveView(session,item)}</div>`)}
    const completed=(state.scienceGapSessions||[]).filter(x=>x.status==="COMPLETED"),latest=completed[completed.length-1]||null;
    const due=(state.scienceGapRetention||[]).filter(x=>!x.completed&&new Date(x.dueAt)<=new Date());
    return shell(`<div class="grid"><div class="card c8"><h2>Michael's Science Gap Diagnostic</h2><p class="muted">Find the breakdown — not just the wrong answer. Cold baseline → controlled language probe → teach → transfer → delayed retention.</p>
      <div class="callout small"><strong>Cold-baseline protection:</strong> Waves/Doppler is excluded from this starter set because Michael has already received Level-Up instruction there. Those skills remain PRIOR_INSTRUCTION rather than clean baseline evidence.</div>
      <button class="btn primary" ${studentRuntimeAllowed()?"":"disabled"} onclick="window.MLUL.startScienceGap()">${latest?"Start a new controlled session":"Start cold baseline"}</button></div>
      <div class="card c4"><div class="kpi"><div class="t">Clean baseline targets</div><div class="n">${scienceGapEligibleItems().length}</div></div><div class="spacer"></div><div class="kpi"><div class="t">Retention due</div><div class="n">${due.length}</div></div></div>
      ${due.length?`<div class="card c12"><h3>Retention checks due</h3><p class="small muted">${due.length} fresh delayed check${due.length===1?" is":"s are"} ready. No reteaching happens before these questions.</p><button class="btn primary" onclick="window.MLUL.startNextScienceGapRetention()">Start next retention check</button></div>`:""}
      ${latest?scienceGapParentSection():""}<div class="card c12"><h3>What Level-Up is testing</h3><p class="small muted">${SCIENCE_GAP.gapCategories.map(x=>escapeHTML(x.replaceAll("_"," "))).join(" · ")}</p></div></div>`);
  }

  async function submitScienceGapCold(){
    const session=state.scienceGapActiveSession,item=scienceGapCurrentItem(session);if(!session||!item)return;
    const chosen=document.querySelector('input[name="scienceGapChoice"]:checked');if(!chosen){alert("Choose an answer first.");return}
    const latency=Math.max(0,Date.now()-Date.parse(session.questionStartedAt||session.startedAt||now()));
    const choiceIndex=Number(chosen.value),isCorrect=SCIENCE_GAP.checkChoice(item.id,choiceIndex,"COLD_BASELINE");
    scienceGapEvidence(session,item,"COLD_BASELINE",{rawResponse:item.choices[choiceIndex],choiceIndex,isCorrect,confidence:document.getElementById("scienceGapConfidence")?.value||null,explanationRaw:document.getElementById("scienceGapExplain")?.value||"",supportCondition:"NONE_COLD",latencyMs:latency});
    if(isCorrect){session.itemIndex+=1;session.stage="COLD_BASELINE";session.questionStartedAt=now();if(session.itemIndex>=(session.coldItemIds||scienceGapEligibleItems()).length)await completeScienceGapSession(session)}
    else{session.stage="CONTROLLED_PROBE";session.questionStartedAt=now()}
    scienceGapSessionRecord(session);await save("science gap cold response");render();
  }

  async function submitScienceGapProbe(){
    const session=state.scienceGapActiveSession,item=scienceGapCurrentItem(session);if(!session||!item)return;
    const chosen=document.querySelector('input[name="scienceGapProbeChoice"]:checked');if(!chosen){alert("Choose an answer first.");return}
    const latency=Math.max(0,Date.now()-Date.parse(session.questionStartedAt||now()));
    const choiceIndex=Number(chosen.value),isCorrect=SCIENCE_GAP.checkChoice(item.id,choiceIndex,"CONTROLLED_PROBE");
    scienceGapEvidence(session,item,"CONTROLLED_PROBE",{rawResponse:item.simplifiedChoices[choiceIndex],choiceIndex,isCorrect,explanationRaw:document.getElementById("scienceGapProbeExplain")?.value||"",supportCondition:"SIMPLIFIED_LANGUAGE",latencyMs:latency});
    session.stage="TEACH";session.questionStartedAt=null;scienceGapSessionRecord(session);await save("science gap controlled probe");render();
  }

  async function beginScienceGapTransfer(){
    const session=state.scienceGapActiveSession;if(!session)return;
    session.stage="TRANSFER";session.questionStartedAt=now();scienceGapSessionRecord(session);await save("science gap begin transfer");render();
  }

  async function submitScienceGapTransfer(){
    const session=state.scienceGapActiveSession,item=scienceGapCurrentItem(session);if(!session||!item)return;
    const chosen=document.querySelector('input[name="scienceGapTransferChoice"]:checked');if(!chosen){alert("Choose an answer first.");return}
    const latency=Math.max(0,Date.now()-Date.parse(session.questionStartedAt||now()));
    const choiceIndex=Number(chosen.value),isCorrect=SCIENCE_GAP.checkChoice(item.id,choiceIndex,"TRANSFER");
    scienceGapEvidence(session,item,"TRANSFER",{rawResponse:item.transferChoices[choiceIndex],choiceIndex,isCorrect,supportCondition:"POST_TEACH_NOVEL_CONTEXT",latencyMs:latency});
    session.itemIndex+=1;session.stage="COLD_BASELINE";session.questionStartedAt=now();
    if(session.itemIndex>=(session.coldItemIds||scienceGapEligibleItems()).length)await completeScienceGapSession(session);
    scienceGapSessionRecord(session);await save("science gap transfer response");render();
  }

  async function completeScienceGapSession(session){
    session.status="COMPLETED";session.completedAt=now();
    const misses=session.responses.filter(x=>x.phase==="COLD_BASELINE"&&!x.isCorrect);state.scienceGapRetention=state.scienceGapRetention||[];
    for(const miss of misses){if(state.scienceGapRetention.some(x=>x.sessionId===session.id&&x.itemId===miss.itemId))continue;state.scienceGapRetention.push({id:`science_gap_retention_${session.id}_${miss.itemId}`,sessionId:session.id,itemId:miss.itemId,targetId:miss.targetId,dueAt:new Date(Date.now()+2*24*60*60*1000).toISOString(),window:"DAY_2",completed:false})}
    scienceGapSessionRecord(session);state.scienceGapActiveSession=null;
  }

  function exportScienceGapCSV(){
    const rows=(state.evidence||[]).filter(e=>e.track==="SCIENCE_GAP");if(!rows.length){alert("No Science Gap evidence to export yet.");return}
    const headers=["createdAt","sessionId","skillId","standard","scienceDomain","interaction_purpose","rawResponse","isCorrect","confidence","explanationRaw","support_condition","responseLatencyMs","instruction_exposure_status","prior_instruction"];
    const q=v=>`"${String(v??"").replaceAll('"','""')}"`;
    const csv=[headers.join(","),...rows.map(r=>headers.map(h=>q(r[h])).join(","))].join("\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`${learnerFileToken()}-Science-Gap-${new Date().toISOString().slice(0,10)}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }

  // Historical records written by since-corrected rules. Records are never changed; this view shows the corrected reading.
  function evidenceIntegrityFlags(){return window.LEVEL_UP_EVIDENCE_INTEGRITY?window.LEVEL_UP_EVIDENCE_INTEGRITY.review(state,{lessons:allLessons()}):[]}
  function evidenceIntegritySection(){
    const flags=evidenceIntegrityFlags();
    if(!flags.length)return `<div class="card c12"><h3>Evidence integrity review</h3><p class="small muted">No saved records were affected by the scoring and labeling corrections of October 21, 2026.</p></div>`;
    const counts=window.LEVEL_UP_EVIDENCE_INTEGRITY.summary(flags);
    const fmtBool=v=>v===true?"correct":v===false?"not correct":"—";
    const rows=flags.slice(0,60).map(f=>`<tr><td>${escapeHTML(f.createdAt?fmt(f.createdAt):"—")}</td><td>${escapeHTML(f.skillId||"—")}</td><td>${escapeHTML(f.code)}</td><td class="small">${escapeHTML(f.detail)}</td><td class="small">${"correctedIsCorrect" in f?`Saved: ${fmtBool(f.savedIsCorrect)} · Corrected: ${fmtBool(f.correctedIsCorrect)}`:escapeHTML(f.correctedLabel||f.correctedStage||f.correctedRole||(f.correctedFresh===false?"Not fresh":f.correctedPriorInstruction?"PRIOR_INSTRUCTION":"Adult review"))}</td></tr>`).join("");
    return `<div class="card c12"><h3>Evidence integrity review</h3><p class="small muted">These saved records were written by a scoring or labeling rule that has since been corrected. The original records are preserved unchanged. Do not rely on the saved result where a corrected reading is shown. Any change to a Track A lifecycle state based on these records needs an adult decision.</p><p class="small">${Object.entries(counts).map(([k,v])=>`<span class="pill warn">${escapeHTML(k)}: ${v}</span>`).join(" ")}</p><div class="tablewrap"><table><thead><tr><th>When</th><th>Skill</th><th>Issue</th><th>What happened</th><th>Corrected reading</th></tr></thead><tbody>${rows}</tbody></table></div>${flags.length>60?`<p class="tiny muted">Showing 60 of ${flags.length}.</p>`:""}</div>`;
  }

  function supportReviewSection(){
    const evidence=state.evidence.filter(e=>e.track==="B"&&e.itemId&&e.prompt);
    return `<section class="card c12"><h3>Review help used</h3><p>Record an observation here after practice. Original answers stay unchanged. These notes do not change independence or retention counts.</p><p>This app does not verify the reviewer’s identity. A student’s report is not an adult observation.</p>${evidence.length?`<label for="supportEvidence">Saved answer</label><select id="supportEvidence">${evidence.slice().reverse().map(e=>`<option value="${escapeHTML(e.id)}">${escapeHTML(e.itemId)} · ${escapeHTML(e.prompt)} · Answer: ${escapeHTML(e.rawResponse)}</option>`).join('')}</select><label for="supportLevel">Help observed</label><select id="supportLevel">${assistanceOptions(null)}</select><label for="supportBasis">Basis for this note</label><select id="supportBasis"><option value="">Choose a basis</option><option value="LIVE_OBSERVATION">I observed the attempt live</option><option value="LATER_DISCUSSION">We discussed it afterward</option><option value="STUDENT_REPORT_ONLY">Student report only</option></select><label for="supportReviewer">Reviewer name or initials</label><input id="supportReviewer" maxlength="80"><label><input type="checkbox" id="supportAttestation">I am the adult recording this note. Identity is self-attested.</label><button class="btn" onclick="window.MLUL.recordSupportReview()">Save a separate support note</button>`:'<p>No saved question answers yet.</p>'}<ul>${(state.supportReviews||[]).map(r=>`<li>${escapeHTML(r.itemId)} · ${escapeHTML(r.reportedHelp)} · ${escapeHTML(r.basis)} · ${escapeHTML(r.reviewer)} · self-attested; not applied to counts</li>`).join('')}</ul></section>`;
  }
  async function recordSupportReview(){
    if(getRoute()!=="parent"||!saveHealthy||!studentRuntimeAllowed())return false;
    const evidence=state.evidence.find(e=>e.id===document.getElementById("supportEvidence")?.value&&e.track==="B"&&e.itemId&&e.prompt);
    const level=document.getElementById("supportLevel")?.value,basis=document.getElementById("supportBasis")?.value,reviewer=document.getElementById("supportReviewer")?.value.trim();
    if(!evidence||!ASSISTANCE_LEVELS.includes(level)||!["LIVE_OBSERVATION","LATER_DISCUSSION","STUDENT_REPORT_ONLY"].includes(basis)||!reviewer||reviewer.length>80||document.getElementById("supportAttestation")?.checked!==true){alert("Choose the answer, help, and basis. Add your name and adult attestation.");return false;}
    const previous=state.supportReviews?JSON.parse(JSON.stringify(state.supportReviews)):null;
    state.supportReviews=[...(state.supportReviews||[]),{id:"support_"+Date.now()+"_"+(state.supportReviews||[]).length,createdAt:now(),evidenceId:evidence.id,itemId:evidence.itemId,questionContentVersion:evidence.question_content_version||null,reportedHelp:level,basis,reviewer,source:"SELF_ATTESTED_REVIEWER_IDENTITY_UNVERIFIED",countingPolicy:"PENDING_APPROVAL",appliedToIndependence:false,appliedToRetention:false}];
    if(!await save("separate parent support note")){if(previous)state.supportReviews=previous;else delete state.supportReviews;return false;}render();return true;
  }

  function parentView(){
    const science=CONTENT.science.map(l=>skillRow(l)).join("");const math=CONTENT.math.map(l=>skillRow(l)).join("");const ela=(CONTENT.ela||[]).map(l=>skillRow(l)).join("");
    const trackARows=TRACK_A_DIAGNOSTIC?TRACK_A_DIAGNOSTIC.SKILLS.map(s=>{const r=trackASkillRecord(s.id);const last=r.lastMaintenance?.result||r.lastMasteryCheck?.result||r.lastVerification?.result||r.lastRepair?.result||r.lastDiagnostic?.result||"—";return `<tr><td>${escapeHTML(s.title)}<div class="tiny muted">${escapeHTML(s.id)}</div></td><td>${escapeHTML(r.canonicalState||"UNKNOWN")}</td><td>${escapeHTML(r.memoryStrength||"FRAGILE")}</td><td>${escapeHTML(last)}</td><td>${trackAPriorInstruction(s.id)?"PRIOR_INSTRUCTION / not cold":"—"}</td></tr>`}).join(""):"";
    const formalCount=state.evidence.filter(e=>e.evidence_class==="FORMAL_CONTROLLED").length;const informalCount=state.evidence.filter(e=>e.evidence_class==="INFORMAL_TRACK_B").length;
    return shell(`<div class="grid"><div class="card c8"><h2>Parent View</h2><p class="muted">Michael's learning record separates school facts, teaching evidence, controlled evidence, lifecycle state, and memory strength. No one score gets to masquerade as the whole story.</p></div><div class="card c4"><div class="kpi"><div class="t">Track B evidence</div><div class="n">${informalCount}</div></div><div class="spacer"></div><div class="kpi"><div class="t">Track A evidence</div><div class="n">${formalCount}</div></div></div>
      ${window.LEVEL_UP_REPAIR?`<section class="card c12"><h3>Student reports of no help</h3><p>These are student reports, not adult-observed independence.</p><ul>${state.evidence.filter(e=>e.self_report_no_help===true).map(e=>`<li>${escapeHTML(e.skillId)} · ${escapeHTML(e.itemId)} · self-reported, not adult-confirmed</li>`).join("")||"<li>No student reports recorded.</li>"}</ul></section>`:""}
      ${window.LEVEL_UP_REPAIR?supportReviewSection():""}
      <section class="card c12"><h3>Worked examples requested</h3><p>Show me how and its new retry are supported practice. They never certify independence or mastery.</p><ul>${(state.sessions||[]).flatMap(s=>(s.academicHelp||[]).map(h=>`<li>${escapeHTML(s.lessonId)} · ${escapeHTML(h.activityId)} · ${escapeHTML(h.source)} · guided help recorded</li>`)).join('')||'<li>No worked examples requested.</li>'}</ul></section>
      ${evidenceIntegritySection()}
      ${studyResultsSection()}
      ${scienceGapParentSection()}
      ${scienceExplanationSection()}
      ${scienceCurriculumSection()}
      <div class="card c12"><h3>Current Physical Science teaching history</h3><p class="small muted">These are Michael's existing Track B lessons and evidence. They remain preserved inside the larger curriculum.</p><div class="tablewrap"><table><thead><tr><th>Skill</th><th>Status</th><th>Immediate score</th><th>Memory</th><th>Baseline note</th></tr></thead><tbody>${science}</tbody></table></div></div>
      <div class="card c12"><h3>Math teaching and bridge skill map</h3><div class="tablewrap"><table><thead><tr><th>Skill</th><th>Status</th><th>Immediate score</th><th>Memory</th><th>Baseline note</th></tr></thead><tbody>${math}</tbody></table></div></div>
      <div class="card c12"><h3>ELA teaching skill map</h3><div class="tablewrap"><table><thead><tr><th>Skill</th><th>Status</th><th>Immediate score</th><th>Memory</th><th>Baseline note</th></tr></thead><tbody>${ela}</tbody></table></div></div>
      <div class="card c12"><h3>Track A controlled math map</h3><div class="tablewrap"><table><thead><tr><th>Skill</th><th>Canonical state</th><th>Memory</th><th>Last diagnostic</th><th>Baseline note</th></tr></thead><tbody>${trackARows}</tbody></table></div></div>
    </div>`)
  }

  function skillRow(l){const s=lessonStatus(l.id);return `<tr><td>${escapeHTML(l.title)}<div class="tiny muted">${escapeHTML(l.id)}</div></td><td>${s.trackBProgress||"NOT_STARTED"}</td><td>${s.score==null?"—":s.score+"%"}</td><td>${s.memoryStrength||"—"}</td><td>${s.instruction_exposure_status||"Not taught in Track B yet"}</td></tr>`}

  function evidenceView(){
    const rows=state.evidence.slice().reverse().map(e=>`<tr><td>${fmt(e.createdAt)}</td><td>${escapeHTML(e.track||"")}</td><td>${escapeHTML(e.attemptNumber??"—")}</td><td>${escapeHTML(e.sessionId||"—")}</td><td>${escapeHTML(e.subject||"")}</td><td>${escapeHTML(e.skillId)}</td><td>${escapeHTML(e.rawResponse)}</td><td>${e.isCorrect===true?"✓":e.isCorrect===false?"Needs work":"—"}</td><td>${escapeHTML(e.evidence_class||"")}</td><td>${escapeHTML(e.interaction_purpose||e.evidenceType||"—")}</td><td>${escapeHTML(e.instruction_exposure_status||"—")}</td><td>${escapeHTML(e.assistance_level||"")}</td><td>${escapeHTML(e.access_condition??"—")}</td><td>${escapeHTML(e.access_condition_source||"UNRECORDED")}</td><td>${e.fresh===true?"fresh":e.fresh===false?"not fresh":"—"} / ${e.reliable===true?"reliable":e.reliable===false?"unreliable":"—"}</td></tr>`).join("")||`<tr><td colspan="15" class="muted">No evidence recorded yet.</td></tr>`;
    return shell(`<div class="card"><div class="row between"><div><h2>Evidence Log</h2><p class="muted small">Raw evidence is preserved. Interpretation never overwrites Michael's original response. Formal controlled evidence keeps freshness, reliability, assistance, access, and prior-instruction status separately queryable.</p></div><button class="btn" onclick="window.MLUL.exportBackup()">Export backup</button></div><div class="tablewrap"><table><thead><tr><th>Time</th><th>Track</th><th>Attempt</th><th>Session</th><th>Subject</th><th>Skill</th><th>Raw response</th><th>Result</th><th>Evidence class</th><th>Purpose</th><th>Exposure</th><th>Assistance</th><th>Access condition</th><th>Access source</th><th>Quality</th></tr></thead><tbody>${rows}</tbody></table></div></div>`)
  }

  function reviewsView(){
    if(window.LEVEL_UP_REPAIR)return shell(window.LEVEL_UP_REPAIR.reviews(state,studentRuntimeAllowed()));
    const rows=state.reviewSchedule.slice().sort((a,b)=>a.dueAt.localeCompare(b.dueAt)).map(r=>{
      const l=lessonById(r.skillId);const due=new Date(r.dueAt);const dueNow=due<=new Date();const status=r.completed?`Completed · ${r.score}%`:dueNow?"Due now":"Scheduled";
      const action=r.completed?"—":dueNow?`<button class="btn ${studentRuntimeAllowed()?"primary":""}" ${studentRuntimeAllowed()?"":"disabled"} onclick="window.MLUL.startReview('${r.id}')">${studentRuntimeAllowed()?"Start fresh review":"Pilot gate"}</button>`:"Not due yet";
      return `<tr><td>${escapeHTML(l?.title||r.skillId)}</td><td>${r.window}</td><td>${due.toLocaleDateString()}</td><td>${status}</td><td>${r.evidence_class} / ${r.instruction_exposure_status}</td><td>${action}</td></tr>`
    }).join("")||`<tr><td colspan="6" class="muted">Complete a Track B lesson to create delayed reviews.</td></tr>`;
    return shell(`<div class="card"><h2>Delayed Retrieval Queue</h2><p class="muted">Immediate success is not mastery. Track B schedules Day 2, Day 7, and Day 21 retrieval checkpoints and generates fresh deterministic items for each window.</p><div class="tablewrap"><table><thead><tr><th>Skill</th><th>Window</th><th>Due</th><th>Status</th><th>Evidence label</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div><div class="callout small"><strong>Freshness rule:</strong> delayed reviews do not reuse the exact teaching prompts. Day 21 includes transfer evidence. Canonical mastery still belongs to Track A.</div></div>`)
  }

  function trackASkillRecord(skillId){
    return state.trackASkillState?.[skillId]||{canonicalState:"UNKNOWN",memoryStrength:"FRAGILE"}
  }

  function trackAPriorInstruction(skillId){
    const taughtIds=new Set(allLessons().filter(l=>(l.priorSkillIds||[]).includes(skillId)).map(l=>l.id));
    const relevant=id=>id===skillId||taughtIds.has(id);
    return (state.schoolExposures||[]).some(e=>e.targetId===skillId&&e.instruction_exposure_status==="PRIOR_INSTRUCTION")||state.evidence.some(e=>relevant(e.skillId) && e.instruction_exposure_status==="PRIOR_INSTRUCTION") ||
      (state.sessions||[]).some(s=>s.track==="B"&&s.instructionDelivered===true&&relevant(s.lessonId));
  }

  // Every prompt Michael has already seen for this skill, including Track B repair practice whose answer was shown.
  // A previously seen prompt is practice evidence, never a fresh controlled probe.
  function trackASeenFingerprints(skillId){
    const seen=new Set();
    for(const e of state.evidence||[]){
      if(e.skillId!==skillId)continue;
      if(e.prompt_fingerprint)seen.add(e.prompt_fingerprint);
      if(e.prompt)seen.add(TRACK_A_DIAGNOSTIC.fingerprint({q:e.prompt}));
    }
    return seen;
  }
  function trackAPromptIsFresh(skillId,item){
    return !trackASeenFingerprints(skillId).has(TRACK_A_DIAGNOSTIC.fingerprint(item));
  }


  function trackAMasteryTasks(skillId){return (state.trackAMasterySchedule||[]).filter(t=>t.skillId===skillId)}

  function ensureTrackAMasterySchedule(skillId,provisionalAt=now()){
    if(!TRACK_A_MASTERY_STATE)return null;
    const rec=trackASkillRecord(skillId);if(!rec.masteryCycleId)rec.masteryCycleId=`ta_cycle_${Date.now()}_${skillId.replace(/[^A-Z0-9]/gi,"_")}`;
    if(!rec.provisionalAt)rec.provisionalAt=provisionalAt;
    const exists=state.trackAMasterySchedule.some(t=>t.cycleId===rec.masteryCycleId);
    if(!exists)state.trackAMasterySchedule.push(...TRACK_A_MASTERY_STATE.createSchedule(skillId,rec.masteryCycleId,rec.provisionalAt));
    rec.masteryEvidence=rec.masteryEvidence||{day2_passed:false,day7_passed:false,delayed_retrieval_passed:false,transfer_passed:false,maintenance_passed:false};
    state.trackASkillState[skillId]=rec;return rec.masteryCycleId;
  }

  async function initializeTrackAMastery(skillId){
    const rec=trackASkillRecord(skillId);if(rec.canonicalState!=="PROVISIONAL"){alert("Formal mastery scheduling begins only after PROVISIONAL evidence.");return}
    ensureTrackAMasterySchedule(skillId,rec.provisionalAt||now());if(!await save("initialize Track A mastery schedule"))return;render();
  }

  function masteryRouteInfo(skillId){
    const rec=trackASkillRecord(skillId);if(!rec.masteryCycleId||!TRACK_A_MASTERY_STATE)return null;
    return TRACK_A_MASTERY_STATE.nextTask(state.trackAMasterySchedule,skillId,now(),rec.canonicalState)
  }

  function masteryTaskLabel(task){
    if(!task)return "Formal mastery check";
    if(task.type==="TRANSFER")return "Transfer check";
    if(task.type==="MAINTENANCE")return "Day 21 maintenance";
    return `${task.checkpoint} retrieval`;
  }

  function trackAAssistanceOptions(selected=null){
    const labels={INDEPENDENT:"Independent",CLARIFIED:"Directions clarified",HINTED:"Hinted",GUIDED:"Guided",TAUGHT:"Taught during item",PARENT_ASSISTED:"Parent assisted"};
    return `<option value="" ${selected?"":"selected"}>Record assistance used</option>`+ASSISTANCE_LEVELS.map(v=>`<option value="${v}" ${v===selected?"selected":""}>${labels[v]}</option>`).join("")
  }

  function trackAActiveRecoverable(){
    const x=state.trackAActiveSession;
    return !!(x && ["ACTIVE","PAUSED","INTERRUPTED_PRESERVED"].includes(x.status) && TRACK_A_DIAGNOSTIC?.skill(x.skillId))
  }

  function trackARouteForSkill(skillId,seen=new Set()){
    if(seen.has(skillId))return {type:"BLOCKED",skillId,reason:"PREREQUISITE_LOOP"};seen.add(skillId);
    const rec=trackASkillRecord(skillId);const st=rec.canonicalState||"UNKNOWN";
    if(["UNKNOWN","DIAGNOSTIC"].includes(st))return {type:"DIAGNOSTIC",skillId};
    if(st==="GAP"){
      if(rec.lastDiagnostic?.result==="PREREQUISITE_TRACE_REQUIRED"){
        const pre=rec.lastDiagnostic?.prerequisite_target;if(!pre)return {type:"REPAIR",skillId};
        const pr=trackASkillRecord(pre);if(["PROVISIONAL","MASTERED","EXTENDED"].includes(pr.canonicalState))return {type:"REPAIR",skillId};
        return trackARouteForSkill(pre,seen);
      }
      return {type:"REPAIR",skillId};
    }
    if(st==="LEARNING")return {type:"REPAIR",skillId};
    if(st==="PRACTICING")return {type:"VERIFY",skillId};
    if(st==="PROVISIONAL"){
      if(!rec.masteryCycleId)return {type:"SETUP_MASTERY",skillId};
      const next=masteryRouteInfo(skillId);if(!next)return {type:"SETUP_MASTERY",skillId};
      if(next.kind==="TASK_DUE")return {type:"MASTERY_TASK",skillId,taskId:next.task.id,task:next.task};
      if(next.kind==="REPAIR_REQUIRED")return {type:"MASTERY_REPAIR",skillId,taskId:next.task.id,task:next.task};
      if(next.kind==="REPLACE_REQUIRED")return {type:"MASTERY_REPLACE",skillId,taskId:next.task.id,task:next.task};
      if(next.kind==="READY_FOR_MASTERY_DECISION")return {type:"MASTERY_DECISION",skillId};
      return {type:"WAITING",skillId,task:next.task};
    }
    if(st==="MASTERED"){
      const next=masteryRouteInfo(skillId);if(!next)return {type:"DONE",skillId};
      if(next.kind==="MAINTENANCE_DUE")return {type:"MAINTENANCE_TASK",skillId,taskId:next.task.id,task:next.task};
      if(next.kind==="MAINTENANCE_REPAIR_REQUIRED")return {type:"MAINTENANCE_REPAIR",skillId,taskId:next.task.id,task:next.task};
      if(next.kind==="REPLACE_REQUIRED")return {type:"MASTERY_REPLACE",skillId,taskId:next.task.id,task:next.task};
      if(next.kind==="DONE")return {type:"DONE",skillId};
      return {type:"WAITING",skillId,task:next.task};
    }
    if(st==="EXTENDED")return {type:"DONE",skillId};
    return {type:"BLOCKED",skillId,reason:"NO_ROUTE"};
  }

  function trackAAction(route){
    if(!route)return "—";const target=TRACK_A_DIAGNOSTIC.skill(route.skillId);const targetName=target?.title||route.skillId;
    let label="";let handler="";
    if(route.type==="DIAGNOSTIC"){label=`Diagnose ${targetName}`;handler=`window.MLUL.startTrackADiagnostic('${route.skillId}')`}
    else if(route.type==="REPAIR"){label=`Repair ${targetName}`;handler=`window.MLUL.startTrackARepair('${route.skillId}')`}
    else if(route.type==="VERIFY"){label=`Verify ${targetName}`;handler=`window.MLUL.startTrackAVerification('${route.skillId}')`}
    else if(route.type==="SETUP_MASTERY"){label="Schedule formal retrieval";handler=`window.MLUL.initializeTrackAMastery('${route.skillId}')`}
    else if(["MASTERY_TASK","MAINTENANCE_TASK"].includes(route.type)){label=masteryTaskLabel(route.task);handler=`window.MLUL.startTrackAMasteryTask('${route.taskId}')`}
    else if(["MASTERY_REPAIR","MAINTENANCE_REPAIR"].includes(route.type)){label=`Repair after ${masteryTaskLabel(route.task)} miss`;handler=`window.MLUL.startTrackARepair('${route.skillId}')`}
    else if(route.type==="MASTERY_REPLACE"){label=`Replace unusable ${masteryTaskLabel(route.task)}`;handler=`window.MLUL.replaceTrackAMasteryTask('${route.taskId}')`}
    else if(route.type==="MASTERY_DECISION"){label="Apply guarded mastery decision";handler=`window.MLUL.finalizeTrackAMastery('${route.skillId}')`}
    else if(route.type==="WAITING")return `<span class="pill info">${route.task?.dueAt?`${escapeHTML(masteryTaskLabel(route.task))} due ${new Date(route.task.dueAt).toLocaleDateString()}`:"Waiting for prior formal evidence"}</span>`;
    else if(route.type==="DONE")return `<span class="pill good">Lifecycle advanced</span>`;
    else return `<span class="pill warn">Route blocked</span>`;
    const enabled=studentRuntimeAllowed()&&!state.activeSession&&!state.trackAActiveSession;
    return `<button class="btn ${enabled?"primary":""}" ${enabled?"":"disabled"} onclick="${handler}">${studentRuntimeAllowed()?escapeHTML(label):`Pilot gate · ${escapeHTML(label)}`}</button>`
  }

  function trackAStatusRow(skill){
    const rec=trackASkillRecord(skill.id);const prior=trackAPriorInstruction(skill.id);const active=state.trackAActiveSession?.skillId===skill.id&&trackAActiveRecoverable();const route=trackARouteForSkill(skill.id);
    const action=active?`<button class="btn ${studentRuntimeAllowed()?"primary":""}" ${studentRuntimeAllowed()?"":"disabled"} onclick="window.MLUL.resumeTrackAPath()">${studentRuntimeAllowed()?"Resume preserved path":"Pilot gate"}</button>`:trackAAction(route);
    const last=rec.lastMaintenance?.result||rec.lastMasteryCheck?.result||rec.lastVerification?.result||rec.lastRepair?.result||rec.lastDiagnostic?.result||"—";
    return `<tr><td>${escapeHTML(skill.title)}<div class="tiny muted">${escapeHTML(skill.id)}</div></td><td>${escapeHTML(rec.canonicalState||"UNKNOWN")}</td><td>${escapeHTML(rec.memoryStrength||"FRAGILE")}</td><td>${prior?"PRIOR_INSTRUCTION":"Cold baseline eligible if controlled"}</td><td>${escapeHTML(last)}</td><td>${action}</td></tr>`
  }

  function trackA(){
    if(!TRACK_A_ENGINE||!TRACK_A_DIAGNOSTIC)return shell(`<div class="card"><h2>Track A</h2><p class="warn">Track A engine is unavailable. Student use remains blocked.</p></div>`);
    const rows=TRACK_A_DIAGNOSTIC.SKILLS.map(trackAStatusRow).join("");
    const active=trackAActiveRecoverable()?`<div class="notice" style="border-color:#0369a1;background:#082f49;color:#bae6fd"><strong>Adaptive path preserved.</strong> ${escapeHTML(TRACK_A_DIAGNOSTIC.skill(state.trackAActiveSession.skillId)?.title||state.trackAActiveSession.skillId)} stopped during ${escapeHTML(state.trackAActiveSession.mode||"Track A work")}. Submitted evidence remains saved. <div class="row" style="margin-top:10px"><button class="btn primary" ${studentRuntimeAllowed()?"":"disabled"} onclick="window.MLUL.resumeTrackAPath()">Resume</button><button class="btn" onclick="window.MLUL.endTrackAPath()">End this set, keep evidence</button></div></div>`:"";
    return shell(`<div class="grid"><div class="card c8"><h2>Track A · Controlled Evidence</h2><p class="muted">Formal diagnostics use fresh, reliable probes and keep access support separate from instructional assistance. No answer feedback is given between probes.</p><div class="callout"><strong>State sequence:</strong> UNKNOWN → DIAGNOSTIC → GAP → LEARNING → PRACTICING → PROVISIONAL → MASTERED → EXTENDED</div></div><div class="card c4"><h3>3-probe rule</h3><p class="small">3/3 controlled → PROVISIONAL support. 2/3 → minimal correction + 2 fresh verification probes. 0–1/3 → trace downward to the first unstable prerequisite.</p></div><div class="card c12">${active}<h3>Math controlled diagnostic map</h3><div class="tablewrap"><table><thead><tr><th>Skill</th><th>Canonical state</th><th>Memory</th><th>Baseline</th><th>Last result</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div><div class="callout warn small" style="margin-top:14px"><strong>Release gate:</strong> student runtime is enabled only when the deterministic pilot gate confirms Home Screen / standalone plus PERSISTENT storage.</div></div></div>`)
  }

  async function startTrackADiagnostic(skillId){
    if(!evidenceSessionAllowed())return;
    if(!studentRuntimeAllowed()){blockStudentRuntime();return}
    if(!TRACK_A_ENGINE||!TRACK_A_DIAGNOSTIC){alert("Track A engine is not loaded.");return}
    if(state.activeSession||state.trackAActiveSession){alert("Finish, resume, or end the preserved session before starting a Track A diagnostic.");return}
    const skill=TRACK_A_DIAGNOSTIC.skill(skillId);if(!skill)return;
    const ok=await persistenceHealthCheck();renderSaveStatus();if(!ok){alert("The app cannot verify persistence, so the diagnostic will not start.");return}
    const rec=trackASkillRecord(skillId);const from=rec.canonicalState||"UNKNOWN";
    if(!["UNKNOWN","DIAGNOSTIC"].includes(from)){alert(`This skill is already routed to ${from}. Use the next required evidence path instead of restarting the cold diagnostic.`);return}
    const decision=TRACK_A_ENGINE.transitionDecision(from,"DIAGNOSTIC",{diagnostic_started:true});if(!decision.allowed){alert("Track A state guard blocked this diagnostic.");return}
    const id=`ta_sess_${Date.now()}_${skillId.replace(/[^A-Z0-9]/gi,"_")}`;const items=TRACK_A_DIAGNOSTIC.generateDiagnostic(skillId,id);
    const session={id,mode:"TRACK_A_DIAGNOSTIC",track:"A",subject:"Math",skillId,startedAt:now(),phase:"DIAGNOSTIC",itemIndex:0,items,responses:[],status:"ACTIVE"};
    state.trackASkillState[skillId]={...rec,canonicalState:"DIAGNOSTIC",diagnosticStartedAt:now(),lastTransitionReason:decision.reason};state.trackAActiveSession=session;
    if(!await save("start Track A diagnostic"))return;
    currentTrackA={session,skill};renderTrackAQuestion();
  }

  function renderTrackAQuestion(){
    const {session,skill}=currentTrackA;const q=session.items[session.itemIndex];if(!q){void finishTrackADiagnostic();return}
    const input=q.choices?q.choices.map((x,i)=>`<label class="choice"><input type="radio" name="trackAAnswer" value="${i}"><span>${escapeHTML(x)}</span></label>`).join(""):`<input type="text" id="trackAFreeAnswer" placeholder="Type Michael's answer exactly. 'I don't know' is allowed.">`;
    document.getElementById("app").innerHTML=shell(`<div class="card"><div class="row between"><div><span class="pill info">FORMAL_CONTROLLED</span><h2 style="margin-top:10px">${escapeHTML(skill.title)}</h2><p class="muted">Controlled probe ${session.itemIndex+1} of 3 · no teaching or correctness feedback between probes</p></div><span class="badge">Track A</span></div><div class="row"><button class="btn" onclick="window.MLUL.readTrackAQuestion()">🔊 Read to me</button><button class="btn" onclick="speechSynthesis.cancel()">■ Stop</button></div><div class="question">${escapeHTML(q.q)}</div><div class="choices">${input}</div><label class="small">How was this question accessed?</label><select id="trackAAccess" onchange="window.MLUL.markAccessObserved(this)">${accessOptions(null)}</select><div class="spacer"></div><label class="small">Assistance used on this probe <strong>(required)</strong></label><select id="trackAAssistance">${trackAAssistanceOptions(null)}</select><div class="spacer"></div><div class="row"><label class="small"><input type="radio" name="trackAConfidence" value="sure"> Sure</label><label class="small"><input type="radio" name="trackAConfidence" value="kinda"> Kinda sure</label><label class="small"><input type="radio" name="trackAConfidence" value="guess"> Guessing</label></div><div class="spacer"></div><div class="row"><button id="trackASubmit" class="btn primary" onclick="window.MLUL.submitTrackAAnswer()">Lock probe</button><button class="btn" onclick="window.MLUL.saveAndExitTrackA()">Save & Exit</button></div><div id="trackAHalt"></div></div>`);renderSaveStatus();window.scrollTo({top:0,behavior:"smooth"});
  }

  function readTrackAQuestion(){
    if(!currentTrackA)return;const q=currentTrackA.session.items[currentTrackA.session.itemIndex];const selector=document.getElementById("trackAAccess");if(selector){selector.value="SYSTEM_READ_ALOUD";markAccessObserved(selector)}speak(q.q+(q.choices?" Choices. "+q.choices.join(". "):""));
  }

  async function submitTrackAAnswer(){
    if(!currentTrackA||currentTrackA.halted)return;const {session}=currentTrackA;const q=session.items[session.itemIndex];let raw="",choiceIndex=null;
    if(q.choices){const chosen=document.querySelector("input[name=trackAAnswer]:checked");if(!chosen){alert("Choose your answer first.");return}choiceIndex=Number(chosen.value);raw=q.choices[choiceIndex]}
    else{const el=document.getElementById("trackAFreeAnswer");raw=el?.value.trim()||"";if(!raw){alert("Type Michael's answer exactly. 'I don't know' is a valid response.");return}}
    const assistance=document.getElementById("trackAAssistance")?.value;if(!ASSISTANCE_LEVELS.includes(assistance)){alert("Record the assistance level before locking this formal probe.");return}
    const accessSelector=document.getElementById("trackAAccess");const accessCondition=validAccessCondition(accessSelector?.value??current.session.questionAccess?.[current.session.itemIndex]?.access_condition);const accessSource=accessSourceFor(accessSelector,accessCondition);const confidence=document.querySelector("input[name=trackAConfidence]:checked")?.value||"not_recorded";
    const priorInstruction=trackAPriorInstruction(session.skillId);const fresh=trackAPromptIsFresh(session.skillId,q);const reliable=q.validated===true;const correct=TRACK_A_DIAGNOSTIC.checkAnswer(q,raw,choiceIndex);const fp=TRACK_A_DIAGNOSTIC.fingerprint(q);
    const ev={id:`ta_ev_${session.id}_${q.id}`,createdAt:now(),studentId:"michael",track:"A",evidence_class:"FORMAL_CONTROLLED",interaction_purpose:"DIAGNOSTIC",instruction_exposure_status:priorInstruction?"PRIOR_INSTRUCTION":null,cold_baseline_eligible:!priorInstruction,subject:"Math",skillId:session.skillId,itemId:q.id,prompt:q.q,prompt_fingerprint:fp,rawResponse:raw,selectedChoiceIndex:choiceIndex,isCorrect:correct,confidence,assistance_level:assistance,access_condition:accessCondition,access_condition_source:accessSource,fresh,reliable,generator:{template_id:q.template_id,template_version:q.template_version,validated:q.validated===true},interpretation:null};
    pushEvidenceOnce(ev);pushSessionResponseOnce(session,ev);session.itemIndex++;state.trackAActiveSession=session;
    const submit=document.getElementById("trackASubmit");if(submit)submit.disabled=true;
    if(!await save("Track A controlled probe")){currentTrackA.halted=true;const h=document.getElementById("trackAHalt");if(h)h.innerHTML=`<div class="callout warn"><strong>Session halted.</strong> The required write did not complete cleanly. Do not continue this diagnostic until the saved state is recovered.</div>`;return}
    if(session.itemIndex<session.items.length){renderTrackAQuestion();return}await finishTrackADiagnostic();
  }

  async function finishTrackADiagnostic(){
    const session=state.trackAActiveSession||currentTrackA?.session;if(!session||session.responses.length!==3)return;
    const probes=session.responses.map(e=>({fresh:e.fresh===true,reliable:e.reliable===true,assistance_level:e.assistance_level,correct:e.isCorrect===true}));const prior=session.responses.some(e=>e.instruction_exposure_status==="PRIOR_INSTRUCTION");const result=TRACK_A_ENGINE.evaluateThreeProbeDiagnostic(probes,{priorInstruction:prior,contradictoryEvidence:false});
    const rec=trackASkillRecord(session.skillId);let target=rec.canonicalState||"DIAGNOSTIC";if(result.result==="PROVISIONAL_SUPPORTED")target="PROVISIONAL";else if(["MISS_DETECTED","PREREQUISITE_TRACE_REQUIRED"].includes(result.result))target="GAP";
    if(target!==rec.canonicalState){const t=TRACK_A_ENGINE.transitionDecision(rec.canonicalState,target,{diagnostic_result:result.result});if(!t.allowed)throw new Error(`Track A transition blocked: ${t.reason}`);rec.canonicalState=target;rec.lastTransitionReason=t.reason}
    const prerequisiteTarget=result.result==="PREREQUISITE_TRACE_REQUIRED"?TRACK_A_DIAGNOSTIC.prerequisiteOf(session.skillId):null;
    rec.lastDiagnostic={sessionId:session.id,result:result.result,correct_count:result.correct_count,next_action:result.next_action,reason:result.reason,cold_baseline_eligible:result.cold_baseline_eligible,instruction_exposure_status:result.instruction_exposure_status,completedAt:now(),prerequisite_target:prerequisiteTarget,verification_required:result.result==="MISS_DETECTED"?2:0};state.trackASkillState[session.skillId]=rec;
    if(rec.canonicalState==="PROVISIONAL")ensureTrackAMasterySchedule(session.skillId,rec.provisionalAt||now());
    session.status="COMPLETED";session.completedAt=now();session.result=result;state.trackAActiveSession=null;if(!await save("finish Track A diagnostic"))return;
    const label=result.result==="PROVISIONAL_SUPPORTED"?"Provisional evidence supported":result.result==="MISS_DETECTED"?"One miss found":"Prerequisite trace needed";const route=result.result==="PREREQUISITE_TRACE_REQUIRED"?(prerequisiteTarget?`Next controlled target: ${TRACK_A_DIAGNOSTIC.skill(prerequisiteTarget).title}.`:"This is the root skill. Teach the smallest missing component before verification."):result.result==="MISS_DETECTED"?"Give the smallest correction, then use two fresh controlled verification probes.":"Schedule delayed retrieval and transfer before mastery can be considered.";
    document.getElementById("app").innerHTML=shell(`<div class="card"><span class="pill ${result.result==="PROVISIONAL_SUPPORTED"?"good":"warn"}">${escapeHTML(label)}</span><h2 style="margin-top:12px">${escapeHTML(TRACK_A_DIAGNOSTIC.skill(session.skillId)?.title||session.skillId)}</h2><div class="big">${result.correct_count==null?"—":result.correct_count+"/3"}</div><p class="muted">Canonical state: ${escapeHTML(rec.canonicalState)}</p><div class="callout"><strong>${escapeHTML(result.next_action)}</strong><p class="small">${escapeHTML(result.reason)}</p><p class="small">${escapeHTML(route)}</p></div>${prior?`<div class="callout warn"><strong>Prior instruction attached.</strong> This formal evidence remains useful, but it is not a clean cold baseline.</div>`:""}<div class="row"><button class="btn primary" onclick="location.hash='track-a'">Back to Track A</button></div></div>`);renderSaveStatus();currentTrackA=null;
  }

  async function resumeTrackAPath(){
    if(!studentRuntimeAllowed()){blockStudentRuntime();return}if(!trackAActiveRecoverable())return;const session=state.trackAActiveSession;session.status="ACTIVE";session.resumedAt=now();state.trackAActiveSession=session;if(!await save("resume Track A path"))return;currentTrackA={session,skill:TRACK_A_DIAGNOSTIC.skill(session.skillId)};
    if(session.mode==="TRACK_A_REPAIR"){if(session.phase==="TEACH")renderTrackARepairTeach();else if(session.itemIndex>=session.items.length)await finishTrackARepair();else renderTrackARepairCheck();return}
    if(session.mode==="TRACK_A_VERIFICATION"){if(session.itemIndex>=session.items.length)await finishTrackAVerification();else renderTrackAVerificationQuestion();return}
    if(session.mode==="TRACK_A_MASTERY"){if(session.itemIndex>=session.items.length)await finishTrackAMasteryTask();else renderTrackAMasteryQuestion();return}
    if(session.itemIndex>=session.items.length){await finishTrackADiagnostic();return}renderTrackAQuestion();
  }

  async function resumeTrackADiagnostic(){return resumeTrackAPath()}

  async function saveAndExitTrackA(){
    if(!currentTrackA){location.hash="track-a";return}const session=currentTrackA.session;session.status="PAUSED";session.pausedAt=now();state.trackAActiveSession=session;if(!await save("pause Track A path"))return;speechSynthesis?.cancel?.();currentTrackA=null;location.hash="track-a";render();
  }

  async function endTrackAPath(){
    const session=state.trackAActiveSession;if(!session)return;session.status="ENDED_PRESERVED";session.endedAt=now();state.trackAActiveSession=null;if(!await save("end Track A path set"))return;currentTrackA=null;render();
  }

  async function endTrackADiagnostic(){return endTrackAPath()}

  async function startTrackARepair(skillId){
    if(!evidenceSessionAllowed())return;
    if(!studentRuntimeAllowed()){blockStudentRuntime();return}
    if(!TRACK_A_REMEDIATION||!TRACK_A_ENGINE){alert("Track A remediation module is unavailable.");return}
    if(state.activeSession||state.trackAActiveSession){alert("Finish, resume, or end the preserved session first.");return}
    const route=trackARouteForSkill(skillId);if(!["REPAIR","MASTERY_REPAIR","MAINTENANCE_REPAIR"].includes(route.type)||route.skillId!==skillId){alert("The adaptive route requires a different prerequisite step first.");return}
    const rec=trackASkillRecord(skillId);const formalRepair=route.type==="MASTERY_REPAIR";const maintenanceRepair=route.type==="MAINTENANCE_REPAIR";if(!["GAP","LEARNING","PRACTICING"].includes(rec.canonicalState)&&!formalRepair&&!maintenanceRepair){alert("This skill is not currently routed to targeted repair.");return}
    if(formalRepair){rec.masteryRepairRequired=true;rec.masteryRepairTaskId=route.taskId}
    if(maintenanceRepair){rec.maintenanceRepairRequired=true;rec.maintenanceRepairTaskId=route.taskId}
    const ok=await persistenceHealthCheck();renderSaveStatus();if(!ok){alert("The app cannot verify persistence, so repair will not start.");return}
    if(rec.canonicalState==="GAP"){const t=TRACK_A_ENGINE.transitionDecision("GAP","LEARNING",{instruction_started:true});if(!t.allowed)throw new Error(`Track A repair transition blocked: ${t.reason}`);rec.canonicalState="LEARNING";rec.lastTransitionReason=t.reason;rec.learningStartedAt=now()}
    const repair=TRACK_A_REMEDIATION.repair(skillId);const id=`ta_repair_${Date.now()}_${skillId.replace(/[^A-Z0-9]/gi,"_")}`;const items=TRACK_A_REMEDIATION.generateComponentChecks(skillId,id);const session={id,mode:"TRACK_A_REPAIR",track:"B",subject:"Math",skillId,startedAt:now(),phase:"TEACH",itemIndex:0,items,responses:[],status:"ACTIVE",teach_access_condition:null,teach_access_condition_source:"UNRECORDED"};state.trackASkillState[skillId]=rec;state.trackAActiveSession=session;if(!await save("start targeted Track B repair"))return;currentTrackA={session,skill:TRACK_A_DIAGNOSTIC.skill(skillId),repair};renderTrackARepairTeach();
  }

  function renderTrackARepairTeach(){
    const {session}=currentTrackA;const repair=currentTrackA.repair||TRACK_A_REMEDIATION.repair(session.skillId);currentTrackA.repair=repair;
    document.getElementById("app").innerHTML=shell(`<div class="card"><div class="row between"><div><span class="pill warn">INFORMAL_TRACK_B · PRIOR_INSTRUCTION</span><h2 style="margin-top:10px">${escapeHTML(repair.title)}</h2><p class="muted">Targeted correction for the smallest identified component: ${escapeHTML(repair.component)}</p></div><span class="badge warn">Teaching</span></div><div class="row"><button class="btn" onclick="window.MLUL.readTrackARepairTeach()">🔊 Read lesson</button><button class="btn" onclick="speechSynthesis.cancel()">■ Stop</button></div><div class="spacer"></div>${repair.teach.map((t,i)=>`<div class="teacher"><strong>Repair ${i+1}</strong><p>${escapeHTML(t[0])}</p><p class="small muted">${escapeHTML(t[1])}</p></div>`).join("")}<label class="small">How was this teaching block accessed?</label><select id="trackARepairTeachAccess" onchange="window.MLUL.markAccessObserved(this)">${accessOptions(session.teach_access_condition)}</select><div class="spacer"></div><label class="small">Michael's say-back (optional)</label><textarea id="trackARepairSayBack" rows="3" placeholder="Type exactly what Michael says"></textarea><div class="spacer"></div><div class="row"><button class="btn primary" onclick="window.MLUL.beginTrackARepairChecks()">Try the component check</button><button class="btn" onclick="window.MLUL.saveAndExitTrackA()">Save & Exit</button></div></div>`);renderSaveStatus();
  }

  function readTrackARepairTeach(){
    if(!currentTrackA)return;const repair=currentTrackA.repair||TRACK_A_REMEDIATION.repair(currentTrackA.session.skillId);const selector=document.getElementById("trackARepairTeachAccess");if(selector){selector.value="SYSTEM_READ_ALOUD";markAccessObserved(selector)}currentTrackA.session.teach_access_condition="SYSTEM_READ_ALOUD";currentTrackA.session.teach_access_condition_source="OBSERVED";speak(repair.teach.map(x=>x.join('. ')).join('. '));
  }

  async function beginTrackARepairChecks(){
    const session=currentTrackA.session;const selector=document.getElementById("trackARepairTeachAccess");const access=validAccessCondition(selector?.value||session.teach_access_condition);const source=access?(selector?.dataset?.accessConditionSource||session.teach_access_condition_source||"UNRECORDED"):"UNRECORDED";const sayBack=document.getElementById("trackARepairSayBack")?.value.trim()||"";
    session.teach_access_condition=access;session.teach_access_condition_source=source;session.phase="COMPONENT_CHECK";session.itemIndex=0;session.instructionDelivered=true;
    pushEvidenceOnce({id:`ta_repair_teach_${session.id}`,createdAt:now(),studentId:"michael",track:"B",evidence_class:"INFORMAL_TRACK_B",interaction_purpose:"INSTRUCTIONAL",instruction_exposure_status:"PRIOR_INSTRUCTION",subject:"Math",skillId:session.skillId,evidenceType:"INSTRUCTION_DELIVERED",prompt:`Targeted repair instruction: ${TRACK_A_REMEDIATION.repair(session.skillId).title}`,rawResponse:sayBack,studentResponsePresent:!!sayBack,isCorrect:null,assistance_level:"TAUGHT",access_condition:access,access_condition_source:source,interpretation:null});state.trackAActiveSession=session;if(!await save("begin targeted repair component checks"))return;renderTrackARepairCheck();
  }

  function renderTrackARepairCheck(){
    const {session}=currentTrackA;const q=session.items[session.itemIndex];if(!q){void finishTrackARepair();return}const input=q.choices?q.choices.map((x,i)=>`<label class="choice"><input type="radio" name="repairAnswer" value="${i}"><span>${escapeHTML(x)}</span></label>`).join(""):`<input type="text" id="repairFreeAnswer" placeholder="Type Michael's answer exactly. 'I don't know' is allowed.">`;
    document.getElementById("app").innerHTML=shell(`<div class="card"><div class="row between"><div><span class="pill warn">Track B repair check</span><h2 style="margin-top:10px">Component check ${session.itemIndex+1} of ${session.items.length}</h2><p class="muted">Teaching feedback is allowed after Michael locks his answer.</p></div><span class="badge">${escapeHTML(currentTrackA.skill.title)}</span></div><div class="row"><button class="btn" onclick="window.MLUL.readTrackARepairQuestion()">🔊 Read to me</button><button class="btn" onclick="speechSynthesis.cancel()">■ Stop</button></div><div class="question">${escapeHTML(q.q)}</div><div class="choices">${input}</div><label class="small">How was this question accessed?</label><select id="repairAccess" onchange="window.MLUL.markAccessObserved(this)">${accessOptions(null)}</select><div class="spacer"></div><label class="small">Assistance used on this check <strong>(required)</strong></label><select id="repairAssistance">${trackAAssistanceOptions(null)}</select><div class="spacer"></div><div class="row"><label class="small"><input type="radio" name="repairConfidence" value="sure"> Sure</label><label class="small"><input type="radio" name="repairConfidence" value="kinda"> Kinda sure</label><label class="small"><input type="radio" name="repairConfidence" value="guess"> Guessing</label></div><div class="spacer"></div><button id="repairSubmit" class="btn primary" onclick="window.MLUL.submitTrackARepairAnswer()">Lock answer</button><div id="repairFeedback"></div></div>`);renderSaveStatus();
  }

  function readTrackARepairQuestion(){const q=currentTrackA.session.items[currentTrackA.session.itemIndex];const selector=document.getElementById("repairAccess");if(selector){selector.value="SYSTEM_READ_ALOUD";markAccessObserved(selector)}speak(q.q+(q.choices?" Choices. "+q.choices.join('. '):""))}

  async function submitTrackARepairAnswer(){
    if(!currentTrackA||currentTrackA.halted)return;const {session}=currentTrackA;const q=session.items[session.itemIndex];let raw="",choiceIndex=null;if(q.choices){const chosen=document.querySelector("input[name=repairAnswer]:checked");if(!chosen){alert("Choose your answer first.");return}choiceIndex=Number(chosen.value);raw=q.choices[choiceIndex]}else{raw=document.getElementById("repairFreeAnswer")?.value.trim()||"";if(!raw){alert("Type Michael's answer exactly. 'I don't know' is valid.");return}}
    const assistance=document.getElementById("repairAssistance")?.value;if(!ASSISTANCE_LEVELS.includes(assistance)){alert("Record the assistance level before locking this repair check.");return}const accessSelector=document.getElementById("repairAccess");const access=validAccessCondition(accessSelector?.value);const accessSource=accessSourceFor(accessSelector,access);const confidence=document.querySelector("input[name=repairConfidence]:checked")?.value||"not_recorded";const correct=TRACK_A_DIAGNOSTIC.checkAnswer(q,raw,choiceIndex);
    const ev={id:`ta_repair_ev_${session.id}_${q.id}`,createdAt:now(),studentId:"michael",track:"B",evidence_class:"INFORMAL_TRACK_B",interaction_purpose:"PRACTICE",instruction_exposure_status:"PRIOR_INSTRUCTION",subject:"Math",skillId:session.skillId,itemId:q.id,prompt:q.q,rawResponse:raw,selectedChoiceIndex:choiceIndex,isCorrect:correct,confidence,assistance_level:assistance,access_condition:access,access_condition_source:accessSource,fresh:true,reliable:q.validated===true,generator:{template_id:q.template_id,template_version:q.template_version,validated:q.validated===true},interpretation:correct?"targeted component check correct":"targeted component check needs more instruction"};pushEvidenceOnce(ev);pushSessionResponseOnce(session,ev);state.trackAActiveSession=session;const submit=document.getElementById("repairSubmit");if(submit)submit.disabled=true;if(!await save("targeted repair component answer")){currentTrackA.halted=true;return}const expected=q.choices?q.choices[q.answer]:q.free;const fb=document.getElementById("repairFeedback");fb.className=`feedback ${correct?"good":"warn"}`;fb.innerHTML=`<strong>${correct?"Yes — that's it.":"Not yet."}</strong><div class="small" style="margin-top:6px">Answer: ${escapeHTML(expected)}</div><button class="btn ${correct?"good":"warn"}" style="margin-top:10px" onclick="window.MLUL.nextTrackARepairCheck()">${session.itemIndex===session.items.length-1?"Finish repair":"Next"}</button>`;
  }

  async function nextTrackARepairCheck(){const session=currentTrackA.session;session.itemIndex++;state.trackAActiveSession=session;if(!await save("next targeted repair check"))return;if(session.itemIndex<session.items.length){renderTrackARepairCheck();return}await finishTrackARepair()}

  async function finishTrackARepair(){
    const session=state.trackAActiveSession||currentTrackA?.session;if(!session||session.mode!=="TRACK_A_REPAIR"||session.responses.length!==session.items.length)return;const verified=session.responses.every(e=>e.isCorrect===true&&e.assistance_level==="INDEPENDENT"&&e.reliable===true);const rec=trackASkillRecord(session.skillId);let transitionReason=null;let retryCreated=null;
    if(verified&&rec.canonicalState==="LEARNING"){const t=TRACK_A_ENGINE.transitionDecision("LEARNING","PRACTICING",{smallest_component_verified:true});if(!t.allowed)throw new Error(`Track A component transition blocked: ${t.reason}`);rec.canonicalState="PRACTICING";rec.lastTransitionReason=t.reason;transitionReason=t.reason}
    if(verified&&rec.masteryRepairRequired&&rec.masteryRepairTaskId){retryCreated=TRACK_A_MASTERY_STATE.retryTask(state.trackAMasterySchedule,rec.masteryRepairTaskId,now());rec.masteryRepairRequired=false;rec.masteryRepairTaskId=null}
    if(verified&&rec.maintenanceRepairRequired&&rec.maintenanceRepairTaskId){retryCreated=TRACK_A_MASTERY_STATE.retryTask(state.trackAMasterySchedule,rec.maintenanceRepairTaskId,now());rec.maintenanceRepairRequired=false;rec.maintenanceRepairTaskId=null}
    rec.lastRepair={sessionId:session.id,result:verified?"COMPONENT_VERIFIED":"NEEDS_MORE_INSTRUCTION",verified,completedAt:now(),independent_check_count:session.responses.filter(e=>e.assistance_level==="INDEPENDENT").length,transition_reason:transitionReason,retry_task_id:retryCreated?.id||null};state.trackASkillState[session.skillId]=rec;session.status="COMPLETED";session.completedAt=now();state.trackAActiveSession=null;if(!await save("finish targeted Track B repair"))return;
    const nextText=retryCreated?`A fresh ${masteryTaskLabel(retryCreated)} retry is ready. The failed evidence was preserved.`:verified&&rec.canonicalState==="PRACTICING"?"Next: two fresh FORMAL_CONTROLLED verification probes.":verified?"Return to the formal evidence path.":"Do not promote the skill from learning yet.";
    document.getElementById("app").innerHTML=shell(`<div class="card"><span class="pill ${verified?"good":"warn"}">${verified?"Component verified":"More repair needed"}</span><h2 style="margin-top:12px">${escapeHTML(TRACK_A_REMEDIATION.repair(session.skillId).title)}</h2><p class="muted">Canonical state: ${escapeHTML(rec.canonicalState)}</p><div class="callout"><strong>${escapeHTML(nextText)}</strong><p class="small">The component check requires every repair-check item correct, reliable, and INDEPENDENT. This is not a percent-score shortcut.</p></div><button class="btn primary" onclick="location.hash='track-a'">Back to Track A</button></div>`);renderSaveStatus();currentTrackA=null;
  }

  async function startTrackAVerification(skillId){
    if(!evidenceSessionAllowed())return;
    if(!studentRuntimeAllowed()){blockStudentRuntime();return}if(!TRACK_A_VERIFICATION||!TRACK_A_ENGINE){alert("Track A verification module is unavailable.");return}if(state.activeSession||state.trackAActiveSession){alert("Finish, resume, or end the preserved session first.");return}const rec=trackASkillRecord(skillId);if(rec.canonicalState!=="PRACTICING"){alert("Formal verification requires the skill to be in PRACTICING.");return}if(rec.lastRepair?.result!=="COMPONENT_VERIFIED"){alert("The smallest corrected component must be explicitly verified before formal verification.");return}const ok=await persistenceHealthCheck();renderSaveStatus();if(!ok){alert("The app cannot verify persistence, so formal verification will not start.");return}
    const id=`ta_verify_${Date.now()}_${skillId.replace(/[^A-Z0-9]/gi,"_")}`;const excluded=[...trackASeenFingerprints(skillId)];const items=TRACK_A_VERIFICATION.generateVerification(skillId,id,excluded);const session={id,mode:"TRACK_A_VERIFICATION",track:"A",subject:"Math",skillId,startedAt:now(),phase:"VERIFICATION",itemIndex:0,items,responses:[],status:"ACTIVE"};state.trackAActiveSession=session;if(!await save("start Track A two-probe verification"))return;currentTrackA={session,skill:TRACK_A_DIAGNOSTIC.skill(skillId)};renderTrackAVerificationQuestion();
  }

  function renderTrackAVerificationQuestion(){
    const {session}=currentTrackA;const q=session.items[session.itemIndex];if(!q){void finishTrackAVerification();return}const input=q.choices?q.choices.map((x,i)=>`<label class="choice"><input type="radio" name="verifyAnswer" value="${i}"><span>${escapeHTML(x)}</span></label>`).join(""):`<input type="text" id="verifyFreeAnswer" placeholder="Type Michael's answer exactly. 'I don't know' is allowed.">`;
    document.getElementById("app").innerHTML=shell(`<div class="card"><div class="row between"><div><span class="pill info">FORMAL_CONTROLLED · MASTERY_CHECK</span><h2 style="margin-top:10px">${escapeHTML(currentTrackA.skill.title)}</h2><p class="muted">Fresh verification probe ${session.itemIndex+1} of 2 · no teaching or correctness feedback between probes</p></div><span class="badge">Track A</span></div><div class="row"><button class="btn" onclick="window.MLUL.readTrackAVerificationQuestion()">🔊 Read to me</button><button class="btn" onclick="speechSynthesis.cancel()">■ Stop</button></div><div class="question">${escapeHTML(q.q)}</div><div class="choices">${input}</div><label class="small">How was this question accessed?</label><select id="verifyAccess" onchange="window.MLUL.markAccessObserved(this)">${accessOptions(null)}</select><div class="spacer"></div><label class="small">Assistance used on this formal probe <strong>(required)</strong></label><select id="verifyAssistance">${trackAAssistanceOptions(null)}</select><div class="spacer"></div><div class="row"><label class="small"><input type="radio" name="verifyConfidence" value="sure"> Sure</label><label class="small"><input type="radio" name="verifyConfidence" value="kinda"> Kinda sure</label><label class="small"><input type="radio" name="verifyConfidence" value="guess"> Guessing</label></div><div class="spacer"></div><div class="row"><button id="verifySubmit" class="btn primary" onclick="window.MLUL.submitTrackAVerificationAnswer()">Lock verification probe</button><button class="btn" onclick="window.MLUL.saveAndExitTrackA()">Save & Exit</button></div><div id="verifyHalt"></div></div>`);renderSaveStatus();
  }

  function readTrackAVerificationQuestion(){const q=currentTrackA.session.items[currentTrackA.session.itemIndex];const selector=document.getElementById("verifyAccess");if(selector){selector.value="SYSTEM_READ_ALOUD";markAccessObserved(selector)}speak(q.q+(q.choices?" Choices. "+q.choices.join('. '):""))}

  async function submitTrackAVerificationAnswer(){
    if(!currentTrackA||currentTrackA.halted)return;const {session}=currentTrackA;const q=session.items[session.itemIndex];let raw="",choiceIndex=null;if(q.choices){const chosen=document.querySelector("input[name=verifyAnswer]:checked");if(!chosen){alert("Choose your answer first.");return}choiceIndex=Number(chosen.value);raw=q.choices[choiceIndex]}else{raw=document.getElementById("verifyFreeAnswer")?.value.trim()||"";if(!raw){alert("Type Michael's answer exactly. 'I don't know' is valid.");return}}const assistance=document.getElementById("verifyAssistance")?.value;if(!ASSISTANCE_LEVELS.includes(assistance)){alert("Record the assistance level before locking this formal verification probe.");return}const accessSelector=document.getElementById("verifyAccess");const access=validAccessCondition(accessSelector?.value);const accessSource=accessSourceFor(accessSelector,access);const confidence=document.querySelector("input[name=verifyConfidence]:checked")?.value||"not_recorded";const prior=trackAPriorInstruction(session.skillId);const fresh=trackAPromptIsFresh(session.skillId,q);const reliable=q.validated===true;const correct=TRACK_A_DIAGNOSTIC.checkAnswer(q,raw,choiceIndex);const fp=TRACK_A_DIAGNOSTIC.fingerprint(q);
    const ev={id:`ta_verify_ev_${session.id}_${q.id}`,createdAt:now(),studentId:"michael",track:"A",evidence_class:"FORMAL_CONTROLLED",interaction_purpose:"MASTERY_CHECK",instruction_exposure_status:prior?"PRIOR_INSTRUCTION":null,cold_baseline_eligible:!prior,subject:"Math",skillId:session.skillId,itemId:q.id,prompt:q.q,prompt_fingerprint:fp,rawResponse:raw,selectedChoiceIndex:choiceIndex,isCorrect:correct,confidence,assistance_level:assistance,access_condition:access,access_condition_source:accessSource,fresh,reliable,generator:{template_id:q.template_id,template_version:q.template_version,validated:q.validated===true},interpretation:null};pushEvidenceOnce(ev);pushSessionResponseOnce(session,ev);session.itemIndex++;state.trackAActiveSession=session;const submit=document.getElementById("verifySubmit");if(submit)submit.disabled=true;if(!await save("Track A verification probe")){currentTrackA.halted=true;const h=document.getElementById("verifyHalt");if(h)h.innerHTML=`<div class="callout warn"><strong>Verification halted.</strong> Required evidence did not save cleanly.</div>`;return}if(session.itemIndex<session.items.length){renderTrackAVerificationQuestion();return}await finishTrackAVerification();
  }

  async function finishTrackAVerification(){
    const session=state.trackAActiveSession||currentTrackA?.session;if(!session||session.mode!=="TRACK_A_VERIFICATION"||session.responses.length!==2)return;const probes=session.responses.map(e=>({fresh:e.fresh===true,reliable:e.reliable===true,assistance_level:e.assistance_level,correct:e.isCorrect===true}));const result=TRACK_A_ENGINE.evaluateTwoProbeVerification(probes);const rec=trackASkillRecord(session.skillId);if(result.result==="VERIFICATION_PASSED"){const t=TRACK_A_ENGINE.transitionDecision(rec.canonicalState,"PROVISIONAL",{verification_result:result.result});if(!t.allowed)throw new Error(`Track A verification transition blocked: ${t.reason}`);rec.canonicalState="PROVISIONAL";rec.provisionalAt=now();rec.lastTransitionReason=t.reason}rec.lastVerification={sessionId:session.id,result:result.result,correct_count:result.correct_count??null,next_action:result.next_action,completedAt:now()};state.trackASkillState[session.skillId]=rec;if(rec.canonicalState==="PROVISIONAL")ensureTrackAMasterySchedule(session.skillId,rec.provisionalAt||now());session.status="COMPLETED";session.completedAt=now();session.result=result;state.trackAActiveSession=null;if(!await save("finish Track A verification"))return;
    const passed=result.result==="VERIFICATION_PASSED";document.getElementById("app").innerHTML=shell(`<div class="card"><span class="pill ${passed?"good":"warn"}">${escapeHTML(result.result)}</span><h2 style="margin-top:12px">${escapeHTML(TRACK_A_DIAGNOSTIC.skill(session.skillId).title)}</h2><p class="muted">Canonical state: ${escapeHTML(rec.canonicalState)}</p><div class="callout"><strong>${escapeHTML(result.next_action)}</strong><p class="small">${passed?"The skill is PROVISIONAL only. Formal delayed retrieval plus transfer are still required before mastery.":result.result==="VERIFICATION_FAILED"?"Return to the smallest missing component and reteach. Do not promote the lifecycle state.":"Replace unusable formal probes; assisted, stale, or unreliable probes do not count."}</p></div><button class="btn primary" onclick="location.hash='track-a'">Back to Track A</button></div>`);renderSaveStatus();currentTrackA=null;
  }


  async function replaceTrackAMasteryTask(taskId){
    const task=TRACK_A_MASTERY_STATE?.taskById(state.trackAMasterySchedule,taskId);if(!task||task.status!=="UNUSABLE"){alert("There is no unusable formal task to replace.");return}
    TRACK_A_MASTERY_STATE.retryTask(state.trackAMasterySchedule,task.id,now());if(!await save("replace unusable formal mastery task"))return;render();
  }

  function maybeFinalizeTrackAMastery(skillId){
    const rec=trackASkillRecord(skillId);const conditions=TRACK_A_MASTERY_STATE.masteryConditions(state.trackAMasterySchedule,skillId);rec.masteryEvidence={...(rec.masteryEvidence||{}),...conditions,maintenance_passed:TRACK_A_MASTERY_STATE.latestTask(state.trackAMasterySchedule,skillId,"Day 21")?.passed===true};rec.memoryStrength=TRACK_A_MASTERY_STATE.memoryStrength(state.trackAMasterySchedule,skillId);
    if(rec.canonicalState==="PROVISIONAL"&&conditions.delayed_retrieval_passed&&conditions.transfer_passed){const targetState="MASTERED";const t=TRACK_A_ENGINE.transitionDecision(rec.canonicalState,targetState,{delayed_retrieval_passed:true,transfer_passed:true});if(!t.allowed)throw new Error(`Track A mastery transition blocked: ${t.reason}`);rec.canonicalState=targetState;rec.masteredAt=now();rec.lastTransitionReason=t.reason;TRACK_A_MASTERY_STATE.unlockMaintenance(state.trackAMasterySchedule,skillId)}
    state.trackASkillState[skillId]=rec;return rec;
  }

  async function finalizeTrackAMastery(skillId){maybeFinalizeTrackAMastery(skillId);if(!await save("guarded Track A mastery decision"))return;render()}

  async function startTrackAMasteryTask(taskId){
    if(!evidenceSessionAllowed())return;
    if(!studentRuntimeAllowed()){blockStudentRuntime();return}
    if(!TRACK_A_MASTERY||!TRACK_A_MASTERY_STATE||!TRACK_A_ENGINE){alert("Formal mastery modules are unavailable.");return}
    if(state.activeSession||state.trackAActiveSession){alert("Finish, resume, or end the preserved session first.");return}
    const task=TRACK_A_MASTERY_STATE.taskById(state.trackAMasterySchedule,taskId);if(!task||task.status!=="SCHEDULED"){alert("This formal task is not available to start.");return}
    if(task.dueAt&&new Date(task.dueAt)>new Date()){alert("This formal task is not due yet.");return}
    const rec=trackASkillRecord(task.skillId);if(task.type==="MAINTENANCE"&&rec.canonicalState!=="MASTERED"){alert("Day 21 maintenance stays locked until mastery is established.");return}if(task.type!=="MAINTENANCE"&&rec.canonicalState!=="PROVISIONAL"){alert("Formal retrieval and transfer require PROVISIONAL state.");return}
    const ok=await persistenceHealthCheck();renderSaveStatus();if(!ok){alert("The app cannot verify persistence, so formal retrieval will not start.");return}
    const id=`ta_mastery_${Date.now()}_${task.id.replace(/[^A-Z0-9]/gi,"_")}`;const excluded=[...trackASeenFingerprints(task.skillId)];const items=task.type==="TRANSFER"?TRACK_A_MASTERY.generateTransfer(task.skillId,id,excluded):TRACK_A_MASTERY.generateRetention(task.skillId,task.checkpoint,id,excluded);
    const phase=task.type==="TRANSFER"?"TRANSFER":task.type==="MAINTENANCE"?"MAINTENANCE":"DELAYED_RETRIEVAL";const session={id,mode:"TRACK_A_MASTERY",track:"A",subject:"Math",skillId:task.skillId,taskId:task.id,checkpoint:task.checkpoint,masteryType:task.type,startedAt:now(),phase,itemIndex:0,items,responses:[],status:"ACTIVE"};state.trackAActiveSession=session;if(!await save("start Track A formal mastery task"))return;currentTrackA={session,skill:TRACK_A_DIAGNOSTIC.skill(task.skillId),task};renderTrackAMasteryQuestion();
  }

  function renderTrackAMasteryQuestion(){
    const {session}=currentTrackA;const task=currentTrackA.task||TRACK_A_MASTERY_STATE.taskById(state.trackAMasterySchedule,session.taskId);currentTrackA.task=task;const q=session.items[session.itemIndex];if(!q){void finishTrackAMasteryTask();return}const input=q.choices?q.choices.map((x,i)=>`<label class="choice"><input type="radio" name="masteryAnswer" value="${i}"><span>${escapeHTML(x)}</span></label>`).join(""):`<input type="text" id="masteryFreeAnswer" placeholder="Type Michael's answer exactly. 'I don't know' is allowed.">`;
    document.getElementById("app").innerHTML=shell(`<div class="card"><div class="row between"><div><span class="pill info">FORMAL_CONTROLLED · MASTERY_CHECK</span><h2 style="margin-top:10px">${escapeHTML(currentTrackA.skill.title)}</h2><p class="muted">${escapeHTML(masteryTaskLabel(task))} · probe ${session.itemIndex+1} of 2 · no teaching or correctness feedback between probes</p></div><span class="badge">Track A</span></div><div class="row"><button class="btn" onclick="window.MLUL.readTrackAMasteryQuestion()">🔊 Read to me</button><button class="btn" onclick="speechSynthesis.cancel()">■ Stop</button></div><div class="question">${escapeHTML(q.q)}</div><div class="choices">${input}</div><label class="small">How was this question accessed?</label><select id="masteryAccess" onchange="window.MLUL.markAccessObserved(this)">${accessOptions(null)}</select><div class="spacer"></div><label class="small">Assistance used on this formal probe <strong>(required)</strong></label><select id="masteryAssistance">${trackAAssistanceOptions(null)}</select><div class="spacer"></div><div class="row"><label class="small"><input type="radio" name="masteryConfidence" value="sure"> Sure</label><label class="small"><input type="radio" name="masteryConfidence" value="kinda"> Kinda sure</label><label class="small"><input type="radio" name="masteryConfidence" value="guess"> Guessing</label></div><div class="spacer"></div><div class="row"><button id="masterySubmit" class="btn primary" onclick="window.MLUL.submitTrackAMasteryAnswer()">Lock formal probe</button><button class="btn" onclick="window.MLUL.saveAndExitTrackA()">Save & Exit</button></div><div id="masteryHalt"></div></div>`);renderSaveStatus();
  }

  function readTrackAMasteryQuestion(){const q=currentTrackA.session.items[currentTrackA.session.itemIndex];const selector=document.getElementById("masteryAccess");if(selector){selector.value="SYSTEM_READ_ALOUD";markAccessObserved(selector)}speak(q.q+(q.choices?" Choices. "+q.choices.join('. '):""))}

  async function submitTrackAMasteryAnswer(){
    if(!currentTrackA||currentTrackA.halted)return;const {session}=currentTrackA;const task=currentTrackA.task||TRACK_A_MASTERY_STATE.taskById(state.trackAMasterySchedule,session.taskId);const q=session.items[session.itemIndex];let raw="",choiceIndex=null;if(q.choices){const chosen=document.querySelector("input[name=masteryAnswer]:checked");if(!chosen){alert("Choose your answer first.");return}choiceIndex=Number(chosen.value);raw=q.choices[choiceIndex]}else{raw=document.getElementById("masteryFreeAnswer")?.value.trim()||"";if(!raw){alert("Type Michael's answer exactly. 'I don't know' is valid.");return}}const assistance=document.getElementById("masteryAssistance")?.value;if(!ASSISTANCE_LEVELS.includes(assistance)){alert("Record the assistance level before locking this formal probe.");return}const accessSelector=document.getElementById("masteryAccess");const access=validAccessCondition(accessSelector?.value);const accessSource=accessSourceFor(accessSelector,access);const confidence=document.querySelector("input[name=masteryConfidence]:checked")?.value||"not_recorded";const prior=trackAPriorInstruction(session.skillId);const fresh=trackAPromptIsFresh(session.skillId,q);const reliable=q.validated===true;const correct=TRACK_A_DIAGNOSTIC.checkAnswer(q,raw,choiceIndex);const fp=TRACK_A_DIAGNOSTIC.fingerprint(q);const evidenceType=task.type==="TRANSFER"?"FORMAL_TRANSFER":task.type==="MAINTENANCE"?"FORMAL_MAINTENANCE":"FORMAL_DELAYED_RETRIEVAL";
    const ev={id:`ta_mastery_ev_${session.id}_${q.id}`,createdAt:now(),studentId:"michael",track:"A",evidence_class:"FORMAL_CONTROLLED",interaction_purpose:"MASTERY_CHECK",evidenceType,instruction_exposure_status:prior?"PRIOR_INSTRUCTION":null,cold_baseline_eligible:!prior,subject:"Math",skillId:session.skillId,itemId:q.id,prompt:q.q,prompt_fingerprint:fp,rawResponse:raw,selectedChoiceIndex:choiceIndex,isCorrect:correct,confidence,assistance_level:assistance,access_condition:access,access_condition_source:accessSource,fresh,reliable,checkpoint:task.checkpoint,transfer:task.type==="TRANSFER"||q.transfer===true,schedule_task_id:task.id,generator:{template_id:q.template_id,template_version:q.template_version,validated:q.validated===true},interpretation:null};pushEvidenceOnce(ev);pushSessionResponseOnce(session,ev);session.itemIndex++;state.trackAActiveSession=session;const submit=document.getElementById("masterySubmit");if(submit)submit.disabled=true;if(!await save("Track A formal mastery probe")){currentTrackA.halted=true;const h=document.getElementById("masteryHalt");if(h)h.innerHTML=`<div class="callout warn"><strong>Formal check halted.</strong> Required evidence did not save cleanly.</div>`;return}if(session.itemIndex<session.items.length){renderTrackAMasteryQuestion();return}await finishTrackAMasteryTask();
  }

  async function finishTrackAMasteryTask(){
    const session=state.trackAActiveSession||currentTrackA?.session;if(!session||session.mode!=="TRACK_A_MASTERY"||session.responses.length!==2)return;const task=TRACK_A_MASTERY_STATE.taskById(state.trackAMasterySchedule,session.taskId);if(!task)return;const completed=TRACK_A_MASTERY_STATE.completeTask(state.trackAMasterySchedule,task.id,session.responses,now());const rec=trackASkillRecord(session.skillId);rec.lastMasteryCheck={taskId:task.id,checkpoint:task.checkpoint,result:completed.result,passed:completed.passed,completedAt:completed.completedAt};if(task.type==="MAINTENANCE")rec.lastMaintenance=rec.lastMasteryCheck;
    if(completed.status==="FAILED"){if(task.type==="MAINTENANCE"){rec.maintenanceRepairRequired=true;rec.maintenanceRepairTaskId=task.id}else{rec.masteryRepairRequired=true;rec.masteryRepairTaskId=task.id}}
    rec.memoryStrength=TRACK_A_MASTERY_STATE.memoryStrength(state.trackAMasterySchedule,session.skillId);state.trackASkillState[session.skillId]=rec;let advanced=false;if(completed.status==="COMPLETED"&&task.type!=="MAINTENANCE"){const before=rec.canonicalState;const after=maybeFinalizeTrackAMastery(session.skillId);advanced=before!==after.canonicalState}if(completed.status==="COMPLETED"&&task.type==="MAINTENANCE"){const updated=trackASkillRecord(session.skillId);updated.masteryEvidence={...(updated.masteryEvidence||{}),maintenance_passed:true};updated.memoryStrength=TRACK_A_MASTERY_STATE.memoryStrength(state.trackAMasterySchedule,session.skillId);state.trackASkillState[session.skillId]=updated}
    session.status="COMPLETED";session.completedAt=now();state.trackAActiveSession=null;if(!await save("finish Track A formal mastery task"))return;const finalRec=trackASkillRecord(session.skillId);const label=completed.result==="PASSED"?(advanced?"MASTERED":"Formal checkpoint passed"):completed.result==="FAILED"?"Retrieval/transfer miss":"Unusable formal evidence";const guidance=completed.result==="PASSED"?(advanced?"Delayed retrieval and transfer both passed through the guarded lifecycle transition. Day 21 maintenance remains separate.":task.type==="MAINTENANCE"?"Maintenance passed. Memory strength can advance without inventing a new lifecycle state.":"The next formal checkpoint stays gated by its schedule."):completed.result==="FAILED"?"Teach the smallest missing component in Track B, preserve PRIOR_INSTRUCTION, then retry with fresh formal probes.":"Do not teach from an assisted/stale/unreliable set. Replace the unusable probes with fresh controlled probes.";
    document.getElementById("app").innerHTML=shell(`<div class="card"><span class="pill ${completed.result==="PASSED"?"good":"warn"}">${escapeHTML(label)}</span><h2 style="margin-top:12px">${escapeHTML(TRACK_A_DIAGNOSTIC.skill(session.skillId).title)}</h2><p class="muted">${escapeHTML(masteryTaskLabel(task))} · Canonical state: ${escapeHTML(finalRec.canonicalState)} · Memory: ${escapeHTML(finalRec.memoryStrength||"FRAGILE")}</p><div class="callout"><strong>${escapeHTML(completed.result)}</strong><p class="small">${escapeHTML(guidance)}</p></div><button class="btn primary" onclick="location.hash='track-a'">Back to Track A</button></div>`);renderSaveStatus();currentTrackA=null;
  }

  function persistenceLabel(){
    const stateName=persistenceStatus?.state||"UNKNOWN_OR_UNSUPPORTED";
    return stateName==="PERSISTENT"?"Persistent mode granted":stateName==="BEST_EFFORT"?"Best-effort storage":"Unknown or unsupported";
  }

  function backupView(){
    const standalone=STORAGE_DURABILITY?STORAGE_DURABILITY.isStandaloneEnvironment(window):false;
    const mirrorText=sameOriginRedundancyDegraded()?`Degraded (${escapeHTML(redundancyComparison)})`:`Synced at revision ${escapeHTML(state.stateRevision??"pre-revision")}`;
    return shell(`<div class="grid"><div class="card c6"><h2>External JSON backup</h2><p class="muted">This is the only protection layer here that survives total loss of this origin's browser storage.</p><button class="btn primary" onclick="window.MLUL.exportBackup()">Attempt portable backup export</button><p class="tiny muted">Last export attempt: ${state.backup?.lastExportAttemptedAt?fmt(state.backup.lastExportAttemptedAt):"none yet"}</p></div><div class="card c6"><h2>Restore JSON</h2><input type="file" id="importFile" accept="application/json,.json"><div class="spacer"></div><button class="btn" onclick="window.MLUL.importBackup()">Restore JSON backup</button></div><div class="card c6"><h3>Home Screen layer</h3><p class="small">Current display mode: <strong>${standalone?"Home Screen / standalone":"browser tab"}</strong>.</p><p class="tiny muted">Home Screen installation and persistent-storage mode address different browser-storage mechanisms. Neither replaces the external JSON backup.</p></div><div class="card c6"><h3>Persistent storage layer</h3><p class="small"><strong>${escapeHTML(persistenceLabel())}</strong></p><button class="btn" ${persistenceStatus?.canRequest?"":"disabled"} onclick="window.MLUL.requestPersistentStorage()">Request persistent storage</button><p class="tiny muted">This request only runs from this parent-facing button, never during init().</p></div><div class="card c6"><h3>Local laptop backup</h3><p class="small"><strong>${escapeHTML(localDurableLabel())}</strong></p><div class="row"><button class="btn primary" onclick="window.MLUL.connectLocalDurableFile()">${localDurableHandle?"Choose another backup file":"Connect local backup file"}</button>${localDurableStatus?.state==="NEEDS_PERMISSION"?'<button class="btn" onclick="window.MLUL.reconnectLocalDurableFile()">Reconnect permission</button>':""}${localDurableStatus?.state==="STALE"?'<button class="btn" onclick="window.MLUL.syncLocalDurableFile()">Sync current learner to file</button>':""}<button class="btn" onclick="window.MLUL.checkLocalDurableFileUI()">Recheck</button></div><p class="tiny muted">Windows/Edge fallback: Level-Up can require a verified local learner backup file when the browser will not grant Persistent mode. A newer or conflicting file is never overwritten automatically.</p></div><div class="card c6"><h3>Shared backend layer</h3><p class="small"><strong>${escapeHTML(sharedPersistenceLabel())}</strong></p><button class="btn" onclick="window.MLUL.checkSharedPersistenceUI()">Recheck shared backend</button><p class="tiny muted">Desktop/cross-device learner use requires authenticated shared persistence when the browser cannot grant persistent local storage.</p></div><div class="card c6"><h3>Same-origin integrity</h3><p class="small">IndexedDB is authoritative. localStorage is a synchronization mirror, not an off-origin backup.</p><p class="small"><strong>Mirror:</strong> ${mirrorText}</p>${sameOriginRedundancyDegraded()&&!redundancyOverrideAcknowledged()?`<button class="btn" onclick="window.MLUL.acknowledgeRedundancyOverride()">Acknowledge degraded redundancy</button>`:""}</div><div class="card c6"><h3>Persistence health</h3><p id="healthText" class="small">Checking…</p><button class="btn" onclick="window.MLUL.checkPersistenceUI()">Run primary persistence test</button></div></div>`)
  }

  async function exportBackup(){
    if(!state.backup)state.backup={lastExportAttemptedAt:null,pendingAfterLesson:false};
    state.backup.lastExportAttemptedAt=now();
    const snapshot=JSON.stringify(state,null,2);
    const blob=new Blob([snapshot],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`${learnerFileToken()}-Level-Up-Backup-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
    await save("backup exported");
  }

  async function requestPersistentStorage(){
    if(!STORAGE_DURABILITY){persistenceStatus={state:"UNKNOWN_OR_UNSUPPORTED",supported:false,canRequest:false,checked:true,error:"module unavailable"};render();return}
    persistenceStatus=await STORAGE_DURABILITY.requestPersistentStorage(navigator.storage);
    render();
  }

  async function refreshPersistenceStatus(){
    if(!STORAGE_DURABILITY){persistenceStatus={state:"UNKNOWN_OR_UNSUPPORTED",supported:false,canRequest:false,checked:true,error:"module unavailable"};return persistenceStatus}
    persistenceStatus=await STORAGE_DURABILITY.getPersistenceStatus(navigator.storage);
    return persistenceStatus;
  }

  function localDurableLabel(){
    const name=localDurableStatus?.state||"UNSUPPORTED";
    if(name==="READY")return `Verified local backup${localDurableStatus?.fileName?" · "+localDurableStatus.fileName:""}`;
    if(name==="NOT_CONFIGURED")return "Local laptop backup not connected";
    if(name==="NEEDS_PERMISSION")return `Local backup needs permission${localDurableStatus?.fileName?" · "+localDurableStatus.fileName:""}`;
    if(name==="STALE")return `Local backup is older than Level-Up${localDurableStatus?.fileName?" · "+localDurableStatus.fileName:""}`;
    if(name==="FILE_AHEAD")return `Local backup is newer than Level-Up${localDurableStatus?.fileName?" · "+localDurableStatus.fileName:""}`;
    if(name==="CONFLICT")return "Local backup conflict";
    if(name==="ERROR")return `Local backup error${localDurableStatus?.error?": "+localDurableStatus.error:""}`;
    return "Local laptop backup unavailable";
  }

  async function storeLocalDurableHandle(handle){
    await idbPut(handle,LOCAL_DURABLE_HANDLE_KEY);
    const readback=await idbGet(LOCAL_DURABLE_HANDLE_KEY);
    if(!readback || readback.kind!=="file")throw new Error("Level-Up could not retain the local backup-file connection.");
    return readback;
  }

  async function refreshLocalDurableStatus(){
    if(!LOCAL_DURABLE_FILE){
      localDurableStatus={state:"UNSUPPORTED",configured:false,permission:null,fileName:null,fileRevision:null,error:"module unavailable"};
      return localDurableStatus;
    }
    const caps=LOCAL_DURABLE_FILE.capability(window);
    if(!caps.canPick && !localDurableHandle){
      localDurableStatus={state:"UNSUPPORTED",configured:false,permission:null,fileName:null,fileRevision:null,error:null};
      return localDurableStatus;
    }
    if(!localDurableHandle){
      localDurableStatus={state:"NOT_CONFIGURED",configured:false,permission:null,fileName:null,fileRevision:null,error:null};
      return localDurableStatus;
    }

    const permission=await LOCAL_DURABLE_FILE.permissionState(localDurableHandle);
    if(permission!=="granted"){
      localDurableStatus={state:"NEEDS_PERMISSION",configured:true,permission,fileName:localDurableHandle.name||null,fileRevision:null,error:null};
      return localDurableStatus;
    }

    const read=await LOCAL_DURABLE_FILE.readSnapshot(localDurableHandle);
    if(!read?.ok){
      localDurableStatus={state:read?.state||"ERROR",configured:true,permission,fileName:localDurableHandle.name||null,fileRevision:null,error:read?.error||null};
      return localDurableStatus;
    }
    if(!read.snapshot){
      localDurableStatus={state:"STALE",configured:true,permission,fileName:localDurableHandle.name||null,fileRevision:0,error:null};
      return localDurableStatus;
    }

    const candidate=prepareLoadedStateSafe(read.snapshot,"MIRROR");
    if(!candidate){
      localDurableStatus={state:"CONFLICT",configured:true,permission,fileName:localDurableHandle.name||null,fileRevision:null,error:`Local backup is not a valid ${CONTENT?.student?.name||"learner"} record.`};
      return localDurableStatus;
    }
    const compared=LOCAL_DURABLE_FILE.compareSnapshots(state,candidate);
    localDurableStatus={
      state:compared.state,
      configured:true,
      permission,
      fileName:localDurableHandle.name||null,
      fileRevision:compared.fileRevision,
      error:null
    };
    return localDurableStatus;
  }

  async function connectLocalDurableFile(){
    if(!LOCAL_DURABLE_FILE){alert("Local laptop backup is unavailable in this build.");return}
    try{
      const handle=await LOCAL_DURABLE_FILE.pickFile(window,{suggestedName:`${learnerFileToken()}-Level-Up-Live-Backup.json`});
      const permission=await LOCAL_DURABLE_FILE.requestPermission(handle);
      if(permission!=="granted"){localDurableHandle=handle;localDurableStatus={state:"NEEDS_PERMISSION",configured:true,permission,fileName:handle.name||null,fileRevision:null,error:null};render();return}
      localDurableHandle=await storeLocalDurableHandle(handle);
      await refreshLocalDurableStatus();

      if(["STALE"].includes(localDurableStatus.state)){
        const synced=await syncLocalDurableFile();
        if(synced)return;
      }
      render();
    }catch(err){
      if(String(err?.name||"")==="AbortError")return;
      localDurableStatus={state:"ERROR",configured:false,permission:null,fileName:null,fileRevision:null,error:String(err?.message||err)};
      render();
    }
  }

  async function reconnectLocalDurableFile(){
    if(!localDurableHandle){await connectLocalDurableFile();return}
    const permission=await LOCAL_DURABLE_FILE.requestPermission(localDurableHandle);
    if(permission!=="granted"){
      localDurableStatus={...localDurableStatus,state:"NEEDS_PERMISSION",permission,error:null};
      render();return;
    }
    await refreshLocalDurableStatus();
    render();
  }

  async function syncLocalDurableFile(){
    if(!LOCAL_DURABLE_FILE||!localDurableHandle||!state)return false;
    const permission=await LOCAL_DURABLE_FILE.requestPermission(localDurableHandle);
    if(permission!=="granted"){
      localDurableStatus={...localDurableStatus,state:"NEEDS_PERMISSION",permission,error:null};
      render();return false;
    }
    const result=await LOCAL_DURABLE_FILE.writeSnapshot(localDurableHandle,state);
    if(!result?.ok){
      localDurableStatus={...localDurableStatus,state:result?.state||"ERROR",permission,fileName:localDurableHandle.name||null,error:result?.error||"Local backup sync failed."};
      render();return false;
    }
    localDurableStatus={state:"READY",configured:true,permission:"granted",fileName:localDurableHandle.name||null,fileRevision:state.stateRevision||0,error:null};
    render();return true;
  }

  async function checkLocalDurableFileUI(){
    await refreshLocalDurableStatus();
    render();
  }

  function sharedPersistenceLabel(){
    const name=sharedPersistenceStatus?.state||"DISABLED";
    if(name==="READY")return "Shared backend verified";
    if(name==="AUTH_REQUIRED")return "Shared backend configured · parent sign-in required";
    if(name==="CONFIG_REQUIRED")return "Shared backend configuration incomplete";
    if(name==="ERROR")return `Shared backend error${sharedPersistenceStatus?.error?": "+sharedPersistenceStatus.error:""}`;
    return "Shared backend not configured";
  }

  async function refreshSharedPersistenceStatus(){
    if(!SHARED_PERSISTENCE){
      sharedStore=null;
      sharedPersistenceStatus={state:"ERROR",configured:false,error:"shared persistence module unavailable"};
      return sharedPersistenceStatus;
    }
    sharedStore=SHARED_PERSISTENCE.createWindowStore(window);
    sharedPersistenceStatus=await sharedStore.health();
    return sharedPersistenceStatus;
  }

  async function writeSharedSnapshotToLocal(snapshot){
    await idbPut(snapshot,STATE_KEY);
    backupMirrorHealthy=mirrorWriteAndReadback(snapshot);
    redundancyComparison=backupMirrorHealthy?"IN_SYNC":"MIRROR_STALE";
    lastDurableRevision=STATE_INTEGRITY.revisionOf(snapshot)||0;
    lastDurableState=JSON.parse(JSON.stringify(snapshot));
    saveHealthy=true;
  }

  async function reconcileSharedPersistence(){
    await refreshSharedPersistenceStatus();
    if(sharedPersistenceStatus?.state!=="READY" || !sharedStore)return sharedPersistenceStatus;

    const remote=await sharedStore.load(CONTENT.student.id);
    if(!remote?.ok){
      sharedPersistenceStatus={state:"ERROR",configured:true,error:remote?.error||"shared learner-state read failed"};
      return sharedPersistenceStatus;
    }

    if(!remote.record){
      const localRevision=STATE_INTEGRITY.revisionOf(state);
      if(localRevision!=null && !firstRunDecisionRequired){
        const pushed=await sharedStore.save(CONTENT.student.id,state,{expectedRevision:0});
        if(!pushed?.ok){
          sharedPersistenceStatus={state:"ERROR",configured:true,error:pushed?.error||"initial shared learner-state save failed"};
          return sharedPersistenceStatus;
        }
        lastRemoteRevision=localRevision;
      }else{
        lastRemoteRevision=0;
      }
      return sharedPersistenceStatus;
    }

    const remoteState=prepareLoadedStateSafe(remote.record.state_json,"PRIMARY");
    if(!remoteState){
      sharedPersistenceStatus={state:"ERROR",configured:true,error:"shared learner state failed integrity validation"};
      return sharedPersistenceStatus;
    }

    const remoteRevision=STATE_INTEGRITY.revisionOf(remoteState);
    const localRevision=STATE_INTEGRITY.revisionOf(state);
    lastRemoteRevision=remoteRevision||0;

    if(firstRunDecisionRequired || localRevision==null || (remoteRevision!=null && remoteRevision>localRevision)){
      state=normalizeStateShape(remoteState);
      firstRunDecisionRequired=false;
      storageRecoveryIssue=null;
      await writeSharedSnapshotToLocal(state);
      return sharedPersistenceStatus;
    }

    if(remoteRevision===localRevision){
      if(JSON.stringify(remoteState)!==JSON.stringify(state)){
        sharedPersistenceStatus={state:"ERROR",configured:true,error:"shared/local revision conflict; same revision contains different learner state"};
      }
      return sharedPersistenceStatus;
    }

    if(localRevision!=null && remoteRevision!=null && localRevision>remoteRevision){
      const pushed=await sharedStore.save(CONTENT.student.id,state,{expectedRevision:remoteRevision});
      if(!pushed?.ok){
        sharedPersistenceStatus={state:"ERROR",configured:true,error:pushed?.error||"shared/local revision conflict"};
        return sharedPersistenceStatus;
      }
      lastRemoteRevision=localRevision;
    }
    return sharedPersistenceStatus;
  }

  async function checkSharedPersistenceUI(){
    await reconcileSharedPersistence();
    render();
  }

  async function acknowledgeRedundancyOverride(){
    if(!state.backup)state.backup={lastExportAttemptedAt:null,pendingAfterLesson:false};
    state.backup.redundancyOverrideAcknowledgedAt=now();
    if(!await save("acknowledge degraded redundancy"))return;
    render();
  }

  function firstRunView(){
    return `<div class="shell">${pageReadingControls()}<main id="learningPage"><div class="card"><h2>No valid learner record is loaded</h2><p class="muted">This can be a true first run or total same-origin storage loss. Level-Up will not silently create a replacement record.</p><div class="callout warn"><strong>Choose deliberately.</strong> Restore an external JSON backup if one exists, or explicitly start a new learner record.</div><input type="file" id="importFile" accept="application/json,.json"><div class="spacer"></div><div class="row"><button class="btn primary" onclick="window.MLUL.importBackup()">Restore JSON backup</button><button class="btn" onclick="window.MLUL.createNewLearnerRecord()">Start a new learner record</button></div></div></main></div>`;
  }

  function mirrorAheadView(){
    const issue=storageRecoveryIssue;
    return `<div class="shell">${pageReadingControls()}<main id="learningPage"><div class="card"><h2>Storage integrity decision required</h2><p class="muted">The localStorage mirror has a higher revision than authoritative IndexedDB. Level-Up will not guess which history to keep.</p><div class="callout warn"><strong>Primary revision:</strong> ${escapeHTML(STATE_INTEGRITY.revisionOf(issue?.rawPrimary)??"pre-revision")} · <strong>Mirror revision:</strong> ${escapeHTML(STATE_INTEGRITY.revisionOf(issue?.rawMirror)??"pre-revision")}</div><div class="row"><button class="btn primary" onclick="window.MLUL.resolveMirrorAhead('MIRROR')">Use newer mirror</button><button class="btn" onclick="window.MLUL.resolveMirrorAhead('PRIMARY')">Keep primary record</button></div></div></main></div>`;
  }

  function primaryMissingView(){
    const issue=storageRecoveryIssue;
    const learner=issue?.mirror?.student||issue?.rawMirror?.student||{};
    const revision=STATE_INTEGRITY.revisionOf(issue?.rawMirror||issue?.mirror);
    const updatedAt=issue?.mirror?.updatedAt||issue?.rawMirror?.updatedAt||null;
    return `<div class="shell">${pageReadingControls()}<main id="learningPage"><div class="card"><h2>Primary learner record unavailable</h2><p class="muted">IndexedDB, the authoritative learner record, is unavailable. A same-origin localStorage mirror is available, but Level-Up will not promote it without your decision.</p><div class="callout"><strong>Learner:</strong> ${escapeHTML(learner.name||learner.id||"Unknown learner")} ${learner.grade?`· Grade ${escapeHTML(learner.grade)}`:""}${learner.school?` · ${escapeHTML(learner.school)}`:""}<br><strong>Mirror revision:</strong> ${escapeHTML(revision??"pre-revision")}<br><strong>Mirror updatedAt:</strong> ${escapeHTML(updatedAt?fmt(updatedAt):"not recorded")} <span class="tiny muted">(informational metadata only)</span></div><div class="callout warn"><strong>Recovery warning:</strong> Restoring this mirror may return the learner to an earlier saved state if the missing primary contained newer changes.</div><input type="file" id="importFile" accept="application/json,.json"><div class="spacer"></div><div class="row"><button class="btn primary" onclick="window.MLUL.restoreMirrorAsAuthoritative()">Restore this backup</button><button class="btn" onclick="window.MLUL.importBackup()">Import a JSON backup instead</button></div></div></main></div>`;
  }

  async function createNewLearnerRecord(){
    const hadPrior=!!storageRecoveryIssue;
    state=normalizeStateShape(freshState());
    state.learnerRecordOrigin=STATE_INTEGRITY.makeLearnerRecordOrigin("NEW",now(),hadPrior);
    lastDurableRevision=STATE_INTEGRITY.maxObservedRevision([storageRecoveryIssue?.rawPrimary,storageRecoveryIssue?.rawMirror]);
    firstRunDecisionRequired=false;storageRecoveryIssue=null;
    if(!await save("create new learner record")){firstRunDecisionRequired=true;return}
    render();
  }

  async function resolveMirrorAhead(choice){
    const issue=storageRecoveryIssue;if(!issue||issue.type!=="MIRROR_AHEAD")return;
    const observed=[issue.rawPrimary,issue.rawMirror,issue.primary,issue.mirror];
    lastDurableRevision=STATE_INTEGRITY.maxObservedRevision(observed);
    if(choice==="MIRROR"){
      state=normalizeStateShape(STATE_INTEGRITY.prepareRestoreCandidate(issue.rawMirror||issue.mirror,{source:"MIRROR",now:now(),observedRevisions:observed}));
    }else{
      state=normalizeStateShape(JSON.parse(JSON.stringify(issue.primary)));
      if(!state.backup)state.backup={lastExportAttemptedAt:null,pendingAfterLesson:false};
      state.backup.lastRecoveryDecision={type:"KEEP_PRIMARY_OVER_AHEAD_MIRROR",decidedAt:now(),observedMirrorRevision:STATE_INTEGRITY.revisionOf(issue.rawMirror)};
      state.stateRevision=lastDurableRevision||state.stateRevision;
    }
    const previousIssue=storageRecoveryIssue;storageRecoveryIssue=null;backupMirrorHealthy=false;redundancyComparison="MIRROR_AHEAD";
    if(!await save("resolve mirror ahead")){storageRecoveryIssue=previousIssue;return}
    render();
  }

  async function restoreMirrorAsAuthoritative(){
    const issue=storageRecoveryIssue;if(!issue||issue.type!=="PRIMARY_MISSING_MIRROR_PRESENT")return;
    const observed=[issue.rawPrimary,issue.rawMirror,issue.mirror];
    const previousIssue=storageRecoveryIssue;
    const previousState=state;
    const previousRevision=lastDurableRevision;
    lastDurableRevision=STATE_INTEGRITY.maxObservedRevision(observed);
    state=normalizeStateShape(STATE_INTEGRITY.prepareRestoreCandidate(issue.rawMirror||issue.mirror,{source:"MIRROR",now:now(),observedRevisions:observed}));
    storageRecoveryIssue=null;backupMirrorHealthy=false;redundancyComparison="MIRROR_STALE";
    if(!await save("restore offered mirror after primary missing")){
      state=previousState;lastDurableRevision=previousRevision;storageRecoveryIssue=previousIssue;backupMirrorHealthy=false;redundancyComparison="MIRROR_STALE";return;
    }
    render();
  }

  function importBackup(){
    const file=document.getElementById("importFile")?.files?.[0];if(!file){alert("Choose a backup file first.");return}
    const r=new FileReader();r.onload=async()=>{
      try{
        const parsed=JSON.parse(r.result);
        if(!STATE_INTEGRITY)throw new Error("Restore validation module is unavailable.");
        const diskRaw=await idbGet(STATE_KEY).catch(()=>null);const mirrorRaw=readLocalBackupRaw();
        const observed=[diskRaw,mirrorRaw,state];
        const baseRevision=STATE_INTEGRITY.maxObservedRevision(observed);
        const candidate=normalizeStateShape(STATE_INTEGRITY.prepareRestoreCandidate(parsed,{source:"JSON",now:now(),observedRevisions:observed}));
        const ok=await persistenceHealthCheck();renderSaveStatus();if(!ok)throw new Error("Persistence health check failed; restore was not attempted.");
        const previous=state?JSON.parse(JSON.stringify(state)):null;const previousRevision=lastDurableRevision;
        state=candidate;lastDurableRevision=baseRevision;
        if(!await save("restore JSON")){state=previous;lastDurableRevision=previousRevision;rebindLiveStateReferences();throw new Error("Restore could not be durably saved; previous learner state was kept in memory.")}
        firstRunDecisionRequired=false;storageRecoveryIssue=null;
        alert("Backup restored.");render();
      }catch(e){alert("Could not restore backup: "+e.message)}
    };r.readAsText(file)
  }

  async function checkPersistenceUI(){const ok=await persistenceHealthCheck();renderSaveStatus();const el=document.getElementById("healthText");if(el)el.innerHTML=ok?"<span style='color:#9af0b8'>PASS: primary IndexedDB response persistence is working.</span>":"<span style='color:#ff9baa'>FAIL: do not run a lesson until primary storage is working.</span>"}

  let homeworkBusy=false;

  async function writeHomework(reason,change){
    if(homeworkBusy)return false;
    if(!evidenceSessionAllowed())return false;
    if(!studentRuntimeAllowed()){blockStudentRuntime();return false;}
    if(!saveHealthy){alert("Repair saving before updating homework.");return false;}
    homeworkBusy=true;
    try{
      if(!await persistenceHealthCheck()){alert("Saving could not be verified.");return false;}
      HOMEWORK.normalize(state);change(state.schoolHomework);
      const ok=await save(reason);if(!ok)alert("This update was not saved. Keep your notes on this page and repair saving before leaving.");
      renderSaveStatus();return ok;
    }finally{homeworkBusy=false;}
  }
  function homeworkExposure(lessonId,source){
    for(const targetId of [...(lessonById(lessonId)?.targetIds||[]),...(lessonById(lessonId)?.priorSkillIds||[])])if(!(state.schoolExposures||[]).some(e=>e.targetId===targetId&&e.source===source))state.schoolExposures.push({targetId,source,instruction_exposure_status:"PRIOR_INSTRUCTION",diagnosticEvidence:false,evidenceClass:null,createdAt:now()});
  }
  function homeworkTeachingAllowed(){if(state.scienceGapActiveSession?.status==="ACTIVE"||state.scienceGapActiveRetention?.status==="ACTIVE"){alert("Finish the active Science Gap check before adding new instruction or games.");return false;}return true;}
  async function saveDailyTasks(){
    const form=document.getElementById("dailyTasks");if(!form)return;
    const d={note:document.getElementById("dayNote")?.value||"",updatedAt:now(),reportType:"SELF_REPORT"};
    if(form.dataset?.scienceLesson)Object.assign(d,{scienceLessonId:form.dataset.scienceLesson,schoolTaskId:form.dataset.schoolTask,codingLessonId:form.dataset.codingLesson,planVersion:"2026-11-27-science"});
    for(const k of ['school','science','apply','coding','review'])d[k]=!!form.querySelector('[name="'+k+'"]')?.checked;
    if(await writeHomework("save daily checklist",h=>{const day=HOMEWORK.dateKey();if(h.days[day]){if(!h.dayHistory)h.dayHistory={};h.dayHistory[day]=[...(h.dayHistory[day]||[]),JSON.parse(JSON.stringify(h.days[day]))];}h.days[day]=d;}))render();
  }
  async function saveHomeworkResource(id){
    const r=HOMEWORK.resources.find(r=>r.id===id);if(!r)return;
    const viewed=!!document.getElementById('seen-'+id)?.checked,note=document.getElementById('note-'+id)?.value||"";
    if((viewed||note.trim())&&!homeworkTeachingAllowed())return;
    if(await writeHomework("save resource report",h=>{h.resources[id]={viewed,note,reportType:"SELF_REPORT",updatedAt:now()};if(viewed||note.trim())homeworkExposure(r.lessonId,'HOMEWORK_RESOURCE_SELF_REPORT');}))render();
  }
  async function addHomeworkTask(){
    const title=document.getElementById('taskTitle')?.value.trim(),raw=document.getElementById('taskLink')?.value.trim()||'',url=raw?HOMEWORK.safeUrl(raw):'';
    if(!title){alert('Enter the assignment title.');return;}if(raw&&!url){alert('Use a valid https school link.');return;}
    const task={id:'hw_'+Date.now(),title:title.slice(0,160),subject:document.getElementById('taskSubject')?.value||'Physical Science',url,due:document.getElementById('taskDue')?.value||'',status:'TO_VERIFY',note:'',createdAt:now()};
    if(await writeHomework('add school assignment',h=>{h.tasks.push(task);}))render();
  }
  async function saveHomeworkTask(i){
    const status=document.getElementById('taskStatus-'+i)?.value,note=document.getElementById('taskNote-'+i)?.value||'';
    if(!['TO_VERIFY','WORKING','READY_TO_SUBMIT','SUBMITTED_SELF_REPORT','TEACHER_CONFIRMED'].includes(status))return;
    if(await writeHomework('save school assignment',h=>{if(h.tasks[i])Object.assign(h.tasks[i],{status,note,updatedAt:now()});}))render();
  }
  async function homeworkGameHint(kind){
    if(!["cart","code"].includes(kind)||!homeworkTeachingAllowed())return;
    const el=document.getElementById(kind==='cart'?'cartResult':'codeResult');if(!el)return;
    if(!await writeHomework("save game hint",h=>{if(!h.gameHints)h.gameHints={};h.gameHints[kind]=true;homeworkExposure(kind==='cart'?'SCI.MOTION.FORCES':'CODING.SCHOOL.EVENTS','HOMEWORK_GAME_HINT');}))return;
    el.textContent=kind==='cart'?'Hint: net force = right push − left push; acceleration = net force / mass. Aim for +2 m/s².':'Hint: initialize once with set score to 0. Each collection should add one point; ending should preserve that score.';
  }
  async function playHomeworkGame(kind){
    if(!homeworkTeachingAllowed())return;
    const input=id=>Number(document.getElementById(id)?.value);
    let details,result,won;
    if(kind==='cart'){
      const m=input('cartMass'),right=input('cartRight'),left=input('cartLeft'),raw=document.getElementById('cartPrediction')?.value;
      if(!raw||![m,right,left,Number(raw)].every(Number.isFinite)||m<=0||right<0||left<0||right>30||left>30){alert('Choose valid forces (0–30 N), mass, and a predicted acceleration.');return;}
      const acceleration=(right-left)/m,prediction=Number(raw);won=Math.abs(acceleration-2)<1e-9&&Math.abs(prediction-acceleration)<1e-9;details={mass:m,right,left,prediction,acceleration};
      result=(won?'Rescue complete! ':'Try another launch. ')+`Net force = ${right-left} N; acceleration = ${acceleration.toFixed(2)} m/s². `+(Math.abs(prediction-acceleration)<1e-9?'Prediction matched.':'Check your prediction.')+' Goal: +2 m/s². This is game practice.';
    }else if(kind==='code'){
      const setup=document.getElementById('codeSetup')?.value,action=document.getElementById('codeAction')?.value,end=document.getElementById('codeEnd')?.value;
      let score=setup==='reset'?0:7;const trace=[score];for(let n=0;n<3;n++){score=action==='add'?score+1:1;trace.push(score);}if(end==='reset')score=0;
      won=setup==='reset'&&action==='add'&&end==='keep';details={setup,action,end,trace,finalScore:score};result=(won?'Program goal complete! ':'Debug and try again. ')+`Score trace: ${trace.join(' → ')}. Final score: ${score}. `+(won?'Explain which event changes score.':'Check initialization, addition, and the end action.');
    }else return;
    const helped=!!state.schoolHomework?.gameHints?.[kind];
    const ok=await writeHomework('save learning game attempt',h=>{h.games.push({id:'game_'+Date.now()+'_'+(h.games.length+1),kind,details,won,assistance_level:helped?'HINTED':null,evidence_class:'INFORMAL_TRACK_B',instruction_exposure_status:'PRIOR_INSTRUCTION',masteryEvidence:false,createdAt:now()});homeworkExposure(kind==='cart'?'SCI.MOTION.FORCES':'CODING.SCHOOL.EVENTS','HOMEWORK_GAME');});
    if(!ok)return;
    document.getElementById(kind==='cart'?'cartResult':'codeResult').textContent=result+(helped?' Hint used; supported practice.':'');
    const cart=document.getElementById('scienceCart');if(kind==='cart'&&cart){cart.style.transform='translateX('+Math.max(-90,Math.min(200,details.acceleration*45))+'px)';}
  }

  function render(){
    if(current)return;
    if(firstRunDecisionRequired){document.getElementById("app").innerHTML=firstRunView();return}
    if(storageRecoveryIssue?.type==="MIRROR_AHEAD"){document.getElementById("app").innerHTML=mirrorAheadView();return}
    if(storageRecoveryIssue?.type==="PRIMARY_MISSING_MIRROR_PRESENT"){document.getElementById("app").innerHTML=primaryMissingView();return}
    const route=getRoute();const view={dashboard,"student-help":()=>shell(window.LEVEL_UP_REPAIR?.help()||"<p>Ask an adult for help.</p>"),"science-homework":()=>shell(window.LEVEL_UP_REPAIR?window.LEVEL_UP_REPAIR.today(state):HOMEWORK?.render(state)||"<p>Refresh to load homework.</p>"),"track-b-coding":codingView,"psat-bridge":()=>shell(PSAT_BRIDGE?.render?.()||"<p>PSAT bridge unavailable.</p>"),"school-plan":schoolPlanView,"track-b":trackB,"track-b-math":()=>trackB("math"),"track-b-ela":()=>trackB("ela"),"science-gap":scienceGapView,parent:parentView,evidence:evidenceView,reviews:reviewsView,"track-a":trackA,backup:backupView}[route]||dashboard;
    document.getElementById("app").innerHTML=view();renderSaveStatus();if(route==="backup")checkPersistenceUI();if(route==="school-plan")SCHOOL_PLAN?.bindLiveTimer?.();
  }

  async function init(){
    try{
      await openDB();
      try{localDurableHandle=await idbGet(LOCAL_DURABLE_HANDLE_KEY)}catch(_){localDurableHandle=null}
      await refreshPersistenceStatus();
      const rawDisk=await idbGet(STATE_KEY);const rawMirror=readLocalBackupRaw();
      const disk=prepareLoadedStateSafe(rawDisk,"PRIMARY");const mirror=prepareLoadedStateSafe(rawMirror,"MIRROR");
      if(disk&&mirror){
        const comparison=STATE_INTEGRITY.compareRevisions(rawDisk,rawMirror);
        state=normalizeStateShape(disk);lastDurableRevision=STATE_INTEGRITY.maxObservedRevision([rawDisk,rawMirror,disk,mirror]);
        if(comparison==="MIRROR_AHEAD"){
          storageRecoveryIssue={type:"MIRROR_AHEAD",primary:disk,mirror,rawPrimary:rawDisk,rawMirror};backupMirrorHealthy=false;redundancyComparison=comparison;saveHealthy=true;
        }else if(comparison==="UNKNOWN_PRE_REVISION"){
          backupMirrorHealthy=false;redundancyComparison=comparison;saveHealthy=true;
          if(!await save("bootstrap revision model"))throw new Error("Could not establish the first revision.");
        }else if(comparison==="MIRROR_STALE"){
          backupMirrorHealthy=mirrorWriteAndReadback(state);redundancyComparison=backupMirrorHealthy?"IN_SYNC":"MIRROR_STALE";saveHealthy=true;
        }else{backupMirrorHealthy=true;redundancyComparison="IN_SYNC";saveHealthy=true}
      }else if(disk){
        state=normalizeStateShape(disk);lastDurableRevision=STATE_INTEGRITY.maxObservedRevision([rawDisk,disk]);saveHealthy=true;
        if(STATE_INTEGRITY.revisionOf(rawDisk)==null){backupMirrorHealthy=false;redundancyComparison="UNKNOWN_PRE_REVISION";if(!await save("bootstrap primary revision"))throw new Error("Could not bootstrap primary revision.")}
        else{backupMirrorHealthy=mirrorWriteAndReadback(state);redundancyComparison=backupMirrorHealthy?"IN_SYNC":"MIRROR_STALE"}
      }else if(mirror){
        const observed=[rawDisk,rawMirror,mirror];
        lastDurableRevision=STATE_INTEGRITY.maxObservedRevision(observed);
        storageRecoveryIssue={type:"PRIMARY_MISSING_MIRROR_PRESENT",mirror,rawMirror,rawPrimary:rawDisk};
        backupMirrorHealthy=false;redundancyComparison="MIRROR_STALE";saveHealthy=true;
      }else{
        state=normalizeStateShape(freshState());firstRunDecisionRequired=true;saveHealthy=true;backupMirrorHealthy=false;redundancyComparison="UNVERIFIED";
        if(rawDisk||rawMirror)storageRecoveryIssue={type:"NO_VALID_RECORD",rawPrimary:rawDisk,rawMirror};
      }
    }catch(e){
      console.error(e);
      state=normalizeStateShape(freshState());firstRunDecisionRequired=true;saveHealthy=false;backupMirrorHealthy=false;redundancyComparison="UNVERIFIED";
    }
    if(state?.stateRevision){lastDurableRevision=state.stateRevision;lastDurableState=JSON.parse(JSON.stringify(state))}
    await reconcileSharedPersistence();
    await refreshLocalDurableStatus();
    if(state?.stateRevision){lastDurableRevision=state.stateRevision;lastDurableState=JSON.parse(JSON.stringify(state))}
    if(!firstRunDecisionRequired&&!storageRecoveryIssue){
      const migrated=await migrateLegacySchoolQuest();
      if(!migrated){
        saveHealthy=false;
        console.error("Legacy School Quest migration could not be verified.");
      }else{
        const backfilled=await backfillLegacySchoolQuestHistory();
        if(!backfilled){
          saveHealthy=false;
          console.error("Legacy School Quest history backfill could not be saved.");
        }
      }
    }
    window.addEventListener("hashchange",async()=>{speechSynthesis?.cancel?.();if(current){clearTimeout(draftSaveTimer);captureDraftFromUI();if(!await save("navigation draft"))return}if(currentTrackA){currentTrackA.session.status="PAUSED";currentTrackA.session.pausedAt=now();state.trackAActiveSession=currentTrackA.session;if(!await save("Track A navigation pause"))return}current=null;currentTrackA=null;render()});
    if(!firstRunDecisionRequired&&!storageRecoveryIssue&&state.activeSession && state.activeSession.status==="ACTIVE"){
      state.activeSession.status="INTERRUPTED_PRESERVED";state.activeSession.interruptedAt=now();upsertSessionRecord(state.activeSession);await save("recover interrupted session");
    }
    if(!firstRunDecisionRequired&&!storageRecoveryIssue&&state.trackAActiveSession && state.trackAActiveSession.status==="ACTIVE"){
      state.trackAActiveSession.status="INTERRUPTED_PRESERVED";state.trackAActiveSession.interruptedAt=now();await save("recover interrupted Track A diagnostic");
    }
    render();
  }

  const appApi={showAcademicHow,recordSupportReview,respondAcademicActivity,setNarrationRate,reteachLesson,readCurrentPage,routeSciencePlacement,scienceTeachingAction,speechControl,changeTeachingModel,saveDailyTasks,saveHomeworkResource,addHomeworkTask,saveHomeworkTask,playHomeworkGame,homeworkGameHint,advanceScienceTeach,refreshPSATBridge,startScienceGap,submitScienceGapCold,submitScienceGapProbe,beginScienceGapTransfer,submitScienceGapTransfer,startNextScienceGapRetention,submitScienceGapRetention,exportScienceGapCSV,readSchoolPlan,refreshSchoolPlan,schoolQuestAccess,getSchoolQuestProgress,schoolQuestStudyContext,saveSchoolQuestProgress,beginSchoolQuestItems,recordSchoolQuestAttempt,recordSchoolQuestAccess,endSchoolQuestStudySession,startLesson,readTeach,beginChecks,readQuestion,submitAnswer,nextQuestion,startReview,readReviewQuestion,submitReviewAnswer,startTrackADiagnostic,readTrackAQuestion,submitTrackAAnswer,startTrackARepair,readTrackARepairTeach,beginTrackARepairChecks,readTrackARepairQuestion,submitTrackARepairAnswer,nextTrackARepairCheck,startTrackAVerification,readTrackAVerificationQuestion,submitTrackAVerificationAnswer,initializeTrackAMastery,startTrackAMasteryTask,readTrackAMasteryQuestion,submitTrackAMasteryAnswer,replaceTrackAMasteryTask,finalizeTrackAMastery,resumeTrackAPath,resumeTrackADiagnostic,saveAndExitTrackA,endTrackAPath,endTrackADiagnostic,manualSave,saveAndExit,resumeInterruptedSession,endPreservedSession,exportBackup,importBackup,checkPersistenceUI,requestPersistentStorage,connectLocalDurableFile,reconnectLocalDurableFile,syncLocalDurableFile,checkLocalDurableFileUI,checkSharedPersistenceUI,acknowledgeRedundancyOverride,createNewLearnerRecord,resolveMirrorAhead,restoreMirrorAsAuthoritative,markAccessObserved,__audit:{RUNTIME_ENABLED,STATE_KEY,PROBE_KEY,ASSISTANCE_LEVELS,ACCESS_CONDITIONS,isValidLearnerState,assistanceLevelForSession,validAccessCondition,accessSourceFor,recoverableSession,captureDraftFromUI,upsertSessionRecord,answersMatch,memoryStrengthForReview,reviewOutcomeFromScore,trackAPriorInstruction,trackAPromptIsFresh,trackAActiveRecoverable,trackARouteForSkill,ensureTrackAMasterySchedule,masteryRouteInfo,maybeFinalizeTrackAMastery,sameOriginRedundancyDegraded,runtimeGateStatus,studentRuntimeAllowed,runtimeBlockMessage,sharedPersistenceStatus:()=>sharedPersistenceStatus,localDurableStatus:()=>localDurableStatus}};
  window.LEVEL_UP_APP=appApi;
  window.MLUL=appApi; // compatibility alias for the current Michael pilot UI
  init();
})();

