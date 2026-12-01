// Test-only additions injected into the production rules in the isolated emulator suite.
// Do not deploy these rules. JSON is opaque to Rules; client validation is not a security boundary.
export const trialRules = `
      function trialEnvelope(limit) {
        let d = request.resource.data;
        return d.keys().hasAll(['json']) && d.keys().hasOnly(['json']) && validJson(d.json, limit);
      }
      match /archiveTrials/{trial} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && trial.matches('^[a-zA-Z0-9_-]{1,64}$') && trialEnvelope(750000);
        match /parts/{part} {
          allow get: if isMember(household);
          allow create: if isOwner(household) && part.matches('^(slots|lots)-[0-9]{4}-[0-9]{2}-[1-9][0-9]*$') &&
            !exists(/databases/$(database)/documents/households/$(household)/archiveTrials/$(trial)) &&
            existsAfter(/databases/$(database)/documents/households/$(household)/archiveTrials/$(trial)) && trialEnvelope(500000);
        }
      }
      match /private/{uid}/archiveTrials/{trial} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create: if isMember(household) && request.auth.uid == uid && trial.matches('^[a-zA-Z0-9_-]{1,64}$') && trialEnvelope(750000);
        match /parts/{part} {
          allow get: if isMember(household) && request.auth.uid == uid;
          allow create: if isMember(household) && request.auth.uid == uid &&
            part.matches('^(external|activity|weights|eaten)-[0-9]{4}-[0-9]{2}-[1-9][0-9]*$') &&
            !exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/archiveTrials/$(trial)) &&
            existsAfter(/databases/$(database)/documents/households/$(household)/private/$(uid)/archiveTrials/$(trial)) && trialEnvelope(500000);
        }
      }
`

// Apply only inside the emulator. Administrator-controlled freeze; no client
// can create, modify, or remove the lock. A present lock fails closed.
export function archiveTestRules(original:string){
 const marker='      // Household membership is provisioned'
 if(!original.includes(marker))throw Error('Rules marker missing')
 const gate=`
      function legacyWritable() {
        return !exists(/databases/$(database)/documents/households/$(household)/migrationControl/lock);
      }
      function dailyWritable(trial) {
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return lock.trial == trial && lock.mode == 'daily';
      }

      // Initial consent path: administrator freezes legacy writes, but each
      // user must create their own private seed and immutable approval.
      function preparing(trial) {
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return lock.mode == 'consent' && lock.trial == trial && lock.cutoff is string;
      }
      function originalPlan() {
        return get(/databases/$(database)/documents/households/$(household)/plans/active).data;
      }
      function sourcePrivateRevision(uid) {
        let path = /databases/$(database)/documents/households/$(household)/private/$(uid);
        return exists(path) ? get(path).data.revision : 0;
      }
      function approvedSeed(uid, trial, cutoff, revision) {
        let approval = get(/databases/$(database)/documents/households/$(household)/migrationApprovals/$(trial)/members/$(uid)).data;
        return approval.trial == trial && approval.cutoff == cutoff &&
          approval.sharedRevision == revision && approval.sourceRevision == sourcePrivateRevision(uid) &&
          exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial));
      }
      function validApproval(trial, uid) {
        let d = request.resource.data;
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return d.keys().hasAll(['trial','cutoff','sharedRevision','sourceRevision']) &&
          d.keys().hasOnly(['trial','cutoff','sharedRevision','sourceRevision']) &&
          d.trial == trial && d.cutoff == lock.cutoff &&
          d.sharedRevision == originalPlan().revision && d.sourceRevision == sourcePrivateRevision(uid) &&
          existsAfter(/databases/$(database)/documents/households/$(household)/dailyTrials/$(trial)) &&
          existsAfter(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial)) &&
          !exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial));
      }
      function initialCutover() {
        let d = request.resource.data;
        let prior = resource.data;
        let members = membership(household);
        let revision = originalPlan().revision;
        return prior.mode == 'consent' && prior.trial is string && prior.cutoff is string &&
          d.keys().hasAll(['mode','trial','cutoff','index']) && d.keys().hasOnly(['mode','trial','cutoff','index']) &&
          d.mode == 'daily' && d.trial == prior.trial && d.cutoff == prior.cutoff &&
          d.index.keys().hasOnly(['version','revision','generations']) &&
          d.index.version == 1 && d.index.revision == 1 &&
          d.index.generations == [{'id': prior.trial, 'cutoff': prior.cutoff}] &&
          exists(/databases/$(database)/documents/households/$(household)/dailyTrials/$(prior.trial)) &&
          approvedSeed(members.ownerUid, prior.trial, prior.cutoff, revision) &&
          approvedSeed(members.partnerUid, prior.trial, prior.cutoff, revision);
      }
      match /migrationApprovals/{trial}/members/{uid} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create: if isMember(household) && request.auth.uid == uid && preparing(trial) && validApproval(trial,uid);
      }
      match /dailyTrials/{trial} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && preparing(trial) && validPlan() && request.resource.data.revision == 1 &&
          request.resource.data.m1 == originalPlan().m1 && request.resource.data.m2 == originalPlan().m2 &&
          existsAfter(/databases/$(database)/documents/households/$(household)/migrationApprovals/$(trial)/members/$(request.auth.uid));
        allow update: if isMember(household) && dailyWritable(trial) && validPlan() &&
          request.resource.data.revision == resource.data.revision + 1 &&
          (isOwner(household) ? request.resource.data.m2 == resource.data.m2 :
            request.resource.data.m1 == resource.data.m1);
      }
      match /private/{uid}/dailyTrials/{trial} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create: if isMember(household) && request.auth.uid == uid && preparing(trial) &&
          validEnvelope(['revision', 'json'], 150000) && request.resource.data.revision == 1 &&
          existsAfter(/databases/$(database)/documents/households/$(household)/migrationApprovals/$(trial)/members/$(uid));
        allow update: if isMember(household) && request.auth.uid == uid && dailyWritable(trial) &&
          validEnvelope(['revision', 'json'], 150000) &&
          request.resource.data.revision == resource.data.revision + 1;
      }
      match /migrationControl/lock {
        allow get: if isMember(household);
        allow update: if isOwner(household) && initialCutover();
      }
 `
 const legacy=original.replace('allow create: if isOwner(household) && validPlan()', 'allow create: if legacyWritable() && isOwner(household) && validPlan()')
  .replace('allow update: if isMember(household) && validPlan()', 'allow update: if legacyWritable() && isMember(household) && validPlan()')
  .replace('allow create: if isMember(household) && request.auth.uid == uid &&','allow create: if legacyWritable() && isMember(household) && request.auth.uid == uid &&')
  .replace('allow update: if isMember(household) && request.auth.uid == uid &&','allow update: if legacyWritable() && isMember(household) && request.auth.uid == uid &&')
 if((legacy.match(/if legacyWritable\(\)/g)??[]).length!==4)throw Error('Legacy write gates incomplete')
 return legacy.replace(marker,()=>gate+trialRules+'\n'+marker)
}
