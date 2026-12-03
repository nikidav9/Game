const clamp=(n,lo=0,hi=100)=>Math.max(lo,Math.min(hi,n));
const rounded=n=>Math.round(n*10000)/10000;
const rate=n=>rounded(clamp(n,0,1));
const pct=n=>new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2}).format(n);
const unit=(n,name)=>n===null?'не проверено':n+' '+name;

export const opsModels={
  devops:{
    initial:{
      metrics:{availability:.978,errorRate:.043,latencyMs:860,queueDepth:180,changeFailureRate:.33,
        restoreMins:115,backupAgeHours:49,errorBudget:40,cost:0,trust:62},
      params:{capacity:158,observability:37,quality:39,automation:25,defectLoad:31,changes:3,failedChanges:1,samples:[],
        lastRestoreChecked:false},
    },
    step({metrics:m,params:p},{period,optionId:option}){
      let {capacity,observability,quality,automation,defectLoad,changes,failedChanges,lastRestoreChecked}=p;
      let trust=m.trust, restoreMins=m.restoreMins, backupAgeHours=m.backupAgeHours+9;
      let jobs=[0,181,198,226,320,192,218][period], discarded=0;
      if(option==='triage-measure'){
        jobs-=44; observability+=21; defectLoad-=16; trust+=7; capacity+=18;
      }
      if(option==='triage-reset'){
        discarded=89; jobs+=21; defectLoad+=14; observability-=7; trust-=9; capacity-=12;
      }
      if(option==='slo-user'){
        jobs-=35; observability+=18; automation+=9; quality+=12; defectLoad-=17; trust+=6;
      }
      if(option==='slo-process'){
        capacity+=4; defectLoad+=9; quality-=5; trust-=5;
      }
      if(option==='release-canary'){
        changes+=2;
        if(defectLoad>28||observability<46){failedChanges+=1;defectLoad-=8;trust-=1;}
        else{quality+=17;defectLoad-=14;trust+=7;}
        automation+=15; capacity+=20; jobs-=27;
      }
      if(option==='release-all'){
        changes+=2;failedChanges+=1+(defectLoad>22?1:0);defectLoad+=quality<65?19:11;quality-=12;trust-=11;jobs+=45;
      }
      if(option==='pressure-budget'){
        capacity+=67; jobs-=81; automation+=12; defectLoad-=17; trust+=7;
        discarded=Math.floor(m.queueDepth*.61);
      }
      if(option==='pressure-retry'){
        jobs+=round(80+m.queueDepth*.21); capacity+=10; defectLoad+=13; trust-=9;
      }
      if(option==='restore-drill'){
        backupAgeHours=observability>=55?3:8;
        restoreMins=clamp(round(76-(automation*.52)-(quality*.23)),14,80);
        lastRestoreChecked=true;
        observability+=9;quality+=10;defectLoad-=16;trust+=8;jobs-=17;
      }
      if(option==='restore-label'){trust-=7;automation-=4;defectLoad+=6;}
      if(option==='handover-guard'){
        observability+=9;defectLoad-=14;jobs-=30;quality+=11;trust+=6;discarded=round(m.queueDepth*.32);
        if(lastRestoreChecked&&restoreMins>45)restoreMins=Math.max(15,restoreMins-9);
        if(lastRestoreChecked)backupAgeHours=Math.max(backupAgeHours-8,3);
      }
      if(option==='handover-fast'){jobs+=103;defectLoad+=17;trust-=9;quality-=13;}
      const queueDepth=clamp(round(m.queueDepth*.83+jobs-capacity-discarded),0,1000);
      observability=clamp(observability);quality=clamp(quality);automation=clamp(automation);
      defectLoad=clamp(defectLoad,1,160);trust=clamp(trust);
      const effectiveFailurePoints=defectLoad*.63+queueDepth*.023+(100-quality)*.038+(100-observability)*.022;
      const errorRate=rate(effectiveFailurePoints/1000);
      const availability=rate(1-(defectLoad*.19+queueDepth*.011+(100-automation)*.013)/1000);
      const latencyMs=clamp(round(125+queueDepth*2.35+defectLoad*4-(automation*.49)),100,6000);
      const samples=[...p.samples,errorRate].slice(-3);
      const rolledMean=samples.reduce((sum,value)=>sum+value,0)/samples.length;
      const errorBudget=clamp(round(100*(1-rolledMean/.005)));
      const changeFailureRate=rate(failedChanges/changes);
      const periodCost=round(4900+capacity*30+queueDepth*17+failedChanges*900+
        (option==='restore-drill'?4100:0)+(option==='release-all'?2400:0));
      const cost=m.cost+periodCost;
      return {
        metrics:{availability,errorRate,latencyMs,queueDepth,changeFailureRate,restoreMins,backupAgeHours,errorBudget,cost,trust},
        params:{capacity,observability,quality,automation,defectLoad,changes,failedChanges,samples,lastRestoreChecked},
        risk:errorRate>.031||queueDepth>280||trust<48,
        goal:availability>=.996&&errorRate<=.005&&latencyMs<=325&&queueDepth<=55&&lastRestoreChecked&&restoreMins<=48&&backupAgeHours<=12&&cost<=130000,
        feedback:`Успешные рабочие запросы: ${pct(1-errorRate)}. p95: ${latencyMs} мс; очередь: ${queueDepth}, расходы за спринт: ${periodCost.toLocaleString('ru-RU')} ₽. ${lastRestoreChecked?`Проверенное восстановление: ${unit(restoreMins,'мин')}, возраст снимка ${backupAgeHours} ч.`:'Восстановление не проверялось в текущей кампании.'}`,
      };
    },
  },
  security:{
    initial:{
      metrics:{managedCoverage:.54,strongAuthCoverage:.41,broadAccess:24,unresolvedAlerts:15,restoreMins:121,
        exposure:74,evidence:2,trust:57},
      params:{learnedOwnerMap:false,reviewQuality:33,continuityConfirmed:false,confirmedSignals:0},
    },
    step({metrics:m,params:p},{period,optionId:option}){
      let {learnedOwnerMap,reviewQuality,continuityConfirmed,confirmedSignals}=p;
      let {managedCoverage,strongAuthCoverage,broadAccess,unresolvedAlerts,restoreMins,evidence,trust}=m;
      let inflow=[0,3,2,4,10,3,2][period], closures=0;
      if(option==='inventory-owner'){
        managedCoverage+=.27; learnedOwnerMap=true; reviewQuality+=12; evidence+=3; trust+=7; closures=4;
      }
      if(option==='inventory-sheet'){managedCoverage-=.06;reviewQuality-=5;inflow+=5;trust-=8;}
      if(option==='access-review'){
        managedCoverage+=learnedOwnerMap ? .055 : .18;
        broadAccess-=round(7+5*managedCoverage);
        reviewQuality+=12;evidence+=3;trust+=6;closures=6;
      }
      if(option==='access-default'){broadAccess+=7;reviewQuality-=8;trust-=7;inflow+=4;}
      if(option==='identity-pilot'){
        strongAuthCoverage+=.38+managedCoverage*.081;reviewQuality+=7;evidence+=2;trust+=6;closures=4;
      }
      if(option==='identity-postpone'){strongAuthCoverage-=.025;trust-=7;inflow+=2;}
      if(option==='signals-triage'){
        closures=15+round(managedCoverage*12);confirmedSignals+=Math.min(unresolvedAlerts+inflow,closures);
        evidence+=6;trust+=8;reviewQuality+=11;
      }
      if(option==='signals-clear'){closures=3;inflow+=7;trust-=11;reviewQuality-=8;}
      if(option==='continuity-drill'){
        restoreMins=clamp(round(90-(reviewQuality*.40)-(managedCoverage*13)),20,105);
        continuityConfirmed=true;evidence+=4;trust+=7;closures=6;managedCoverage+=.04;
      }
      if(option==='continuity-promise'){restoreMins+=17;trust-=6;inflow+=3;}
      if(option==='evidence-review'){
        managedCoverage+=.13;strongAuthCoverage+=.065;trust+=10;evidence+=5;broadAccess-=5;closures=7;
      }
      if(option==='evidence-vanity'){reviewQuality-=11;trust-=14;inflow+=5;broadAccess+=3;}
      managedCoverage=rate(managedCoverage);strongAuthCoverage=rate(strongAuthCoverage);
      evidence=clamp(evidence,0,200);trust=clamp(trust);reviewQuality=clamp(reviewQuality);
      broadAccess=clamp(broadAccess,0,80);unresolvedAlerts=clamp(unresolvedAlerts+inflow-closures,0,150);
      const exposure=clamp(round((1-managedCoverage)*31+(1-strongAuthCoverage)*26+broadAccess*.79+
        unresolvedAlerts*.61+(continuityConfirmed?restoreMins*.055:9)+(100-reviewQuality)*.11));
      return {
        metrics:{managedCoverage,strongAuthCoverage,broadAccess,unresolvedAlerts,restoreMins,exposure,evidence,trust},
        params:{learnedOwnerMap,reviewQuality,continuityConfirmed,confirmedSignals},
        risk:exposure>=71||trust<45||unresolvedAlerts>=37,
        goal:managedCoverage>=.83&&strongAuthCoverage>=.82&&broadAccess<=11&&unresolvedAlerts<=11&&
          continuityConfirmed&&restoreMins<=60&&exposure<=33&&evidence>=18&&trust>=62,
        feedback:`Учтено ${pct(managedCoverage)} ресурсов, защищено ${pct(strongAuthCoverage)} учётных записей. Осталось ${broadAccess} широких доступов и ${unresolvedAlerts} сигналов без подтверждения. Остаточный риск: ${exposure}/100. ${continuityConfirmed?'Восстановление подтверждено на учебном снимке.':'Восстановление в кампании пока не проверено.'}`,
      };
    },
  },
};
function round(n){return Math.round(n)}
