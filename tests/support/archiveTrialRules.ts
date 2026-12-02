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
// can create or remove the lock; only approved cutover updates are allowed.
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
        return (lock.mode == 'consent' && lock.trial == trial && lock.cutoff is string) ||
          (lock.mode == 'rolloverConsent' && lock.next == trial && lock.next != lock.trial &&
            lock.nextCutoff is string && lock.nextCutoff > lock.cutoff);
      }
      function originalPlan() {
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return lock.mode == 'rolloverConsent' ?
          get(/databases/$(database)/documents/households/$(household)/dailyTrials/$(lock.trial)).data :
          get(/databases/$(database)/documents/households/$(household)/plans/active).data;
      }
      function sourcePrivateRevision(uid) {
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        let path = lock.mode == 'rolloverConsent' ?
          /databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(lock.trial) :
          /databases/$(database)/documents/households/$(household)/private/$(uid);
        return exists(path) ? get(path).data.revision : 0;
      }
      function approvedSeed(uid, trial, cutoff, revision, sourceTrial) {
        let approval = get(/databases/$(database)/documents/households/$(household)/migrationApprovals/$(trial)/members/$(uid)).data;
        return approval.trial == trial && approval.cutoff == cutoff &&
          approval.sharedRevision == revision && approval.sourceRevision == sourcePrivateRevision(uid) && approval.get('sourceTrial','') == sourceTrial &&
          exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial));
      }
      function validApproval(trial, uid) {
        let d = request.resource.data;
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return d.keys().hasAll(['trial','cutoff','sharedRevision','sourceRevision']) &&
          d.keys().hasOnly(['trial','cutoff','sharedRevision','sourceRevision','sourceTrial']) &&
          d.trial == trial &&
          (lock.mode == 'rolloverConsent' ? (d.cutoff == lock.nextCutoff && d.sourceTrial == lock.trial) :
            (d.cutoff == lock.cutoff && !('sourceTrial' in d))) &&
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
          approvedSeed(members.ownerUid, prior.trial, prior.cutoff, revision, '') &&
          approvedSeed(members.partnerUid, prior.trial, prior.cutoff, revision, '');
      }
      // For rollover the prior private documents must exist. A single get per
      // source revision and reuse of resource.data keep cutover within the
      // per-operation Rules document-access limit without dropping checks.
      function approvedRolloverSeed(uid, prior, revision) {
        let approval = get(/databases/$(database)/documents/households/$(household)/migrationApprovals/$(prior.next)/members/$(uid)).data;
        let source = get(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(prior.trial)).data;
        return approval.trial == prior.next && approval.cutoff == prior.nextCutoff &&
          approval.sharedRevision == revision && approval.sourceRevision == source.revision &&
          approval.sourceTrial == prior.trial &&
          exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(prior.next));
      }
      function rolloverCutover() {
        let d = request.resource.data;
        let prior = resource.data;
        let members = membership(household);
        let revision = get(/databases/$(database)/documents/households/$(household)/dailyTrials/$(prior.trial)).data.revision;
        return prior.mode == 'rolloverConsent' && prior.next is string && prior.next != prior.trial &&
          prior.nextCutoff is string && prior.nextCutoff > prior.cutoff &&
          d.keys().hasAll(['mode','trial','cutoff','index']) && d.keys().hasOnly(['mode','trial','cutoff','index']) &&
          d.mode == 'daily' && d.trial == prior.next && d.cutoff == prior.nextCutoff &&
          (prior.index.version == 2 ? appendPagedIndex(prior,d) : appendLegacyIndex(prior,d)) &&
          exists(/databases/$(database)/documents/households/$(household)/dailyTrials/$(prior.next)) &&
          approvedRolloverSeed(members.ownerUid, prior, revision) &&
          approvedRolloverSeed(members.partnerUid, prior, revision);
      }
      match /migrationApprovals/{trial}/members/{uid} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create: if isMember(household) && request.auth.uid == uid && preparing(trial) && validApproval(trial,uid);
      }
      match /dailyTrials/{trial} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && recoveryTarget(trial) && validPlan() && request.resource.data.m2 != null &&
          existsAfter(/databases/$(database)/documents/households/$(household)/recoveryApprovals/$(trial)/members/$(request.auth.uid));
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
        allow create: if isMember(household) && request.auth.uid == uid && recoveryTarget(trial) &&
          validEnvelope(['revision','json'],150000) &&
          existsAfter(/databases/$(database)/documents/households/$(household)/recoveryApprovals/$(trial)/members/$(uid));
        allow create: if isMember(household) && request.auth.uid == uid && preparing(trial) &&
          validEnvelope(['revision', 'json'], 150000) && request.resource.data.revision == 1 &&
          existsAfter(/databases/$(database)/documents/households/$(household)/migrationApprovals/$(trial)/members/$(uid));
        allow update: if isMember(household) && request.auth.uid == uid && dailyWritable(trial) &&
          validEnvelope(['revision', 'json'], 150000) &&
          request.resource.data.revision == resource.data.revision + 1;
      }
      function beginRollover() {
        let d = request.resource.data;
        let prior = resource.data;
        return prior.mode == 'daily' &&
          d.keys().hasAll(['mode','trial','cutoff','index','next','nextCutoff']) &&
          d.keys().hasOnly(['mode','trial','cutoff','index','next','nextCutoff']) &&
          d.mode == 'rolloverConsent' && d.trial == prior.trial && d.cutoff == prior.cutoff && d.index == prior.index &&
          (prior.index.version == 2 ? pagedShape(prior) && prior.index.revision < 2147483647 : prior.index.generations.size() < 120) &&
          d.next is string && d.next.matches('^[a-zA-Z0-9_-]{1,64}$') && d.next != prior.trial &&
          d.nextCutoff is string && d.nextCutoff.matches('^20[0-9]{2}-[0-9]{2}-[0-9]{2}$') && d.nextCutoff > prior.cutoff &&
          !exists(/databases/$(database)/documents/households/$(household)/cancelledMigrations/$(d.next)) &&
          !exists(/databases/$(database)/documents/households/$(household)/archiveTrials/$(d.next)) &&
          !exists(/databases/$(database)/documents/households/$(household)/dailyTrials/$(d.next));
      }
      function resumesPrior(d,prior) {
        return prior.mode == 'rolloverConsent' &&
          d.keys().hasAll(['mode','trial','cutoff','index']) && d.keys().hasOnly(['mode','trial','cutoff','index']) &&
          d.mode == 'daily' && d.trial == prior.trial && d.cutoff == prior.cutoff && d.index == prior.index;
      }
      function cancelRollover() {
        let prior = resource.data;
        let marker = getAfter(/databases/$(database)/documents/households/$(household)/cancelledMigrations/$(prior.next)).data;
        return resumesPrior(request.resource.data,prior) &&
          marker == {'trial':prior.next,'sourceTrial':prior.trial,'cutoff':prior.nextCutoff};
      }
      function validCancellation(trial) {
        let prior = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        let after = getAfter(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return prior.mode == 'rolloverConsent' && prior.next == trial && resumesPrior(after,prior) &&
          request.resource.data == {'trial':trial,'sourceTrial':prior.trial,'cutoff':prior.nextCutoff};
      }
      match /cancelledMigrations/{trial} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && validCancellation(trial);
      }
      function recoveryTarget(trial) {
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return household.matches('^restore-test-[a-z0-9-]{1,40}$') &&
          lock.mode == 'restoreConsent' && lock.trial == trial &&
          !exists(/databases/$(database)/documents/households/$(household)/plans/active);
      }
      function recoveryMarker(trial,uid) {
        let d = request.resource.data;
        let shared = getAfter(/databases/$(database)/documents/households/$(household)/dailyTrials/$(trial)).data;
        let own = getAfter(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial)).data;
        return d.keys().hasAll(['trial','sharedRevision','personalRevision']) &&
          d.keys().hasOnly(['trial','sharedRevision','personalRevision']) &&
          d.trial == trial && d.sharedRevision == shared.revision && d.personalRevision == own.revision &&
          !exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial));
      }
      function recoveredMember(uid,trial,revision) {
        let marker = get(/databases/$(database)/documents/households/$(household)/recoveryApprovals/$(trial)/members/$(uid)).data;
        let own = get(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial)).data;
        return marker.trial == trial && marker.sharedRevision == revision && marker.personalRevision == own.revision;
      }
      function finishRecovery() {
        let prior = resource.data;
        let d = request.resource.data;
        let members = membership(household);
        let shared = get(/databases/$(database)/documents/households/$(household)/dailyTrials/$(prior.trial)).data;
        return household.matches('^restore-test-[a-z0-9-]{1,40}$') &&
          prior.mode == 'restoreConsent' &&
          !exists(/databases/$(database)/documents/households/$(household)/plans/active) &&
          d == {'mode':'daily','trial':prior.trial,'cutoff':prior.cutoff,'index':prior.index} &&
          recoveredMember(members.ownerUid,prior.trial,shared.revision) &&
          recoveredMember(members.partnerUid,prior.trial,shared.revision);
      }
      match /recoveryApprovals/{trial}/members/{uid} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create: if isMember(household) && request.auth.uid == uid && recoveryTarget(trial) && recoveryMarker(trial,uid);
      }

      // Only administrator-provisioned normalized recovery generations,
      // only before the caller's immutable approval, never on production.
      function normalizedRestoreWritable(trial) {
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return lock.mode == 'restoreConsent' && lock.get('format','legacy') == 'normalized' &&
          recoveryTarget(lock.trial) &&
          exists(/databases/$(database)/documents/households/$(household)/normalizedRestoreGenerations/$(trial)) &&
          !exists(/databases/$(database)/documents/households/$(household)/recoveryApprovals/$(lock.trial)/members/$(request.auth.uid));
      }
      match /normalizedRestoreGenerations/{trial} {
        allow get: if isMember(household);
      }
      function normalizedWritable(trial) {
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return trial.matches('^[a-zA-Z0-9_-]{1,64}$') &&
          (lock.mode == 'daily' ?
            exists(/databases/$(database)/documents/households/$(household)/archiveTrials/$(trial)) :
            normalizedRestoreWritable(trial));
      }
      function normalizedOwnSource(trial,uid) {
        let lock = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        return lock.mode == 'restoreConsent' ? normalizedRestoreWritable(trial) :
          exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/archiveTrials/$(trial));
      }
      function normalizedProof() {
        let d = request.resource.data;
        return d.keys().hasOnly(['digest']) && d.keys().hasAll(['digest']) && digestString(d.digest);
      }
      match /normalizedRestoreProofs/{trial} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && normalizedRestoreWritable(trial) && normalizedProof() &&
          !exists(/databases/$(database)/documents/households/$(household)/normalizedArchives/$(trial)) &&
          existsAfter(/databases/$(database)/documents/households/$(household)/normalizedArchives/$(trial));
      }
      match /private/{uid}/normalizedRestoreProofs/{trial} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create: if isMember(household) && request.auth.uid == uid && normalizedRestoreWritable(trial) && normalizedProof() &&
          !exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/normalizedArchives/$(trial)) &&
          existsAfter(/databases/$(database)/documents/households/$(household)/private/$(uid)/normalizedArchives/$(trial));
      }
      function restoringNormalized() {
        return get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data.mode == 'restoreConsent';
      }
      match /normalizedArchives/{trial} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && normalizedWritable(trial) && trialEnvelope(750000) &&
          (!restoringNormalized() || existsAfter(/databases/$(database)/documents/households/$(household)/normalizedRestoreProofs/$(trial)));
        match /parts/{part} {
          allow get: if isMember(household);
          allow create: if isOwner(household) && normalizedWritable(trial) &&
            part.matches('^(slots|lots)-[0-9]{4}-[0-9]{2}-[1-9][0-9]*$') &&
            !exists(/databases/$(database)/documents/households/$(household)/normalizedArchives/$(trial)) &&
            existsAfter(/databases/$(database)/documents/households/$(household)/normalizedArchives/$(trial)) && trialEnvelope(500000);
        }
      }
      match /private/{uid}/normalizedArchives/{trial} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create: if isMember(household) && request.auth.uid == uid && normalizedWritable(trial) &&
          normalizedOwnSource(trial,uid) &&
          exists(/databases/$(database)/documents/households/$(household)/normalizedArchives/$(trial)) && trialEnvelope(750000) &&
          (!restoringNormalized() || existsAfter(/databases/$(database)/documents/households/$(household)/private/$(uid)/normalizedRestoreProofs/$(trial)));
        match /parts/{part} {
          allow get: if isMember(household) && request.auth.uid == uid;
          allow create: if isMember(household) && request.auth.uid == uid && normalizedWritable(trial) &&
            part.matches('^(external|activity|weights|eaten)-[0-9]{4}-[0-9]{2}-[1-9][0-9]*$') &&
            !exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/normalizedArchives/$(trial)) &&
            existsAfter(/databases/$(database)/documents/households/$(household)/private/$(uid)/normalizedArchives/$(trial)) && trialEnvelope(500000);
        }
      }

      function validMonthIndex(trial,month) {
        return dailyWritable(trial) && month.matches('^[0-9]{4}-(0[1-9]|1[0-2])$') && trialEnvelope(750000);
      }
      match /normalizedMonthIndexes/{trial}/months/{month} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && validMonthIndex(trial,month);
      }
      match /private/{uid}/normalizedMonthIndexes/{trial}/months/{month} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create: if isMember(household) && request.auth.uid == uid && validMonthIndex(trial,month) &&
          existsAfter(/databases/$(database)/documents/households/$(household)/normalizedMonthIndexes/$(trial)/months/$(month));
      }

      match /pagedCatalogs/{trial} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && dailyWritable(trial) && trialEnvelope(750000);
        match /pages/{digest} {
          allow get: if isMember(household);
          allow create: if isOwner(household) && dailyWritable(trial) &&
            digest.matches('^[a-f0-9]{64}$') &&
            !exists(/databases/$(database)/documents/households/$(household)/pagedCatalogs/$(trial)) &&
            existsAfter(/databases/$(database)/documents/households/$(household)/pagedCatalogs/$(trial)) && trialEnvelope(750000);
        }
      }

      function digestString(s) {
        return s is string && s.matches('^[a-f0-9]{64}$');
      }
      function pageShape(p,number,id) {
        return p.keys().hasAll(['version','number','previous','generations','digest']) &&
          p.keys().hasOnly(['version','number','previous','generations','digest']) &&
          p.version == 2 && p.number == number && p.digest == id && digestString(id) &&
          (number == 1 ? p.previous == null : digestString(p.previous)) &&
          p.generations is list && p.generations.size() > 0 && p.generations.size() <= 32;
      }
      function pagedShape(d) {
        let i = d.index;
        let t = i.tail;
        return i.keys().hasAll(['version','revision','pageCount','head','latest','digest','tail']) &&
          i.keys().hasOnly(['version','revision','pageCount','head','latest','digest','tail']) &&
          i.version == 2 && i.revision is int && i.revision > 0 && i.revision <= 2147483647 &&
          i.pageCount is int && i.pageCount > 0 &&
          pageShape(t,i.pageCount,i.head) && digestString(i.digest) &&
          i.revision == (i.pageCount-1)*32 + t.generations.size() &&
          i.latest == {'id':d.trial,'cutoff':d.cutoff} &&
          t.generations[t.generations.size()-1] == i.latest;
      }
      function firstCatalogRows(id) {
        let p = getAfter(/databases/$(database)/documents/households/$(household)/sealedCatalogPages/$(id)).data;
        return pageShape(p,1,id) && p.generations.size() == 32 ? p.generations : [];
      }
      function secondCatalogRows(id) {
        let p = getAfter(/databases/$(database)/documents/households/$(household)/sealedCatalogPages/$(id)).data;
        return pageShape(p,2,id) && p.generations.size() == 32 ? firstCatalogRows(p.previous).concat(p.generations) : [];
      }
      function thirdCatalogRows(id) {
        let p = getAfter(/databases/$(database)/documents/households/$(household)/sealedCatalogPages/$(id)).data;
        return pageShape(p,3,id) && p.generations.size() == 32 ? secondCatalogRows(p.previous).concat(p.generations) : [];
      }
      function convertedRows(i) {
        return i.pageCount == 1 ? i.tail.generations :
          (i.pageCount == 2 ? firstCatalogRows(i.tail.previous) :
            (i.pageCount == 3 ? secondCatalogRows(i.tail.previous) : thirdCatalogRows(i.tail.previous))).concat(i.tail.generations);
      }
      function upgradeCatalog() {
        let prior = resource.data;
        let d = request.resource.data;
        return prior.mode == 'daily' && prior.index.version == 1 &&
          d.keys().hasAll(['mode','trial','cutoff','index']) && d.keys().hasOnly(['mode','trial','cutoff','index']) &&
          d.mode == 'daily' && d.trial == prior.trial && d.cutoff == prior.cutoff &&
          pagedShape(d) && d.index.pageCount <= 4 &&
          d.index.revision == prior.index.revision &&
          convertedRows(d.index) == prior.index.generations;
      }
      function appendPagedIndex(prior,d) {
        let a = prior.index;
        let b = d.index;
        let next = {'id':prior.next,'cutoff':prior.nextCutoff};
        return pagedShape(prior) && pagedShape(d) && b.revision == a.revision+1 &&
          (a.tail.generations.size() < 32 ?
            b.pageCount == a.pageCount && b.tail.previous == a.tail.previous &&
            b.tail.generations == a.tail.generations.concat([next]) :
            b.pageCount == a.pageCount+1 && b.tail.previous == a.head &&
            b.tail.generations == [next] &&
            getAfter(/databases/$(database)/documents/households/$(household)/sealedCatalogPages/$(a.head)).data == a.tail);
      }
      function appendLegacyIndex(prior,d) {
        let generations = prior.index.generations;
        return prior.index.version == 1 && prior.index.revision == generations.size() &&
          generations.size() > 0 && generations.size() < 120 &&
          generations[generations.size()-1] == {'id':prior.trial,'cutoff':prior.cutoff} &&
          d.index.keys().hasOnly(['version','revision','generations']) &&
          d.index.version == 1 && d.index.revision == prior.index.revision+1 &&
          d.index.generations == generations.concat([{'id':prior.next,'cutoff':prior.nextCutoff}]);
      }
      function maySealCatalog(id) {
        let old = get(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        let after = getAfter(/databases/$(database)/documents/households/$(household)/migrationControl/lock).data;
        let p = request.resource.data;
        return pageShape(p,p.number,id) && p.generations.size() == 32 &&
          after.mode == 'daily' && after.index.version == 2 &&
          ((old.mode == 'daily' && old.index.version == 1 && after.trial == old.trial &&
            after.index.revision == old.index.revision && p.number < after.index.pageCount) ||
           (old.mode == 'rolloverConsent' && old.index.version == 2 && p == old.index.tail &&
            after.trial == old.next && after.index.tail.previous == id));
      }
      match /sealedCatalogPages/{digest} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && maySealCatalog(digest);
      }

      function validReadPrevious(trial,uid,d) {
        return !('previous' in d) || (d.previous is string && d.previous != trial &&
          exists(/databases/$(database)/documents/households/$(household)/normalizedReadModes/$(d.previous)) &&
          get(/databases/$(database)/documents/households/$(household)/migrationApprovals/$(trial)/members/$(uid)).data.sourceTrial == d.previous);
      }
      match /private/{uid}/verifiedMonthRoutes/{trial}/months/{month} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create, update: if isMember(household) && request.auth.uid == uid && dailyWritable(trial) &&
          month.matches('^[0-9]{4}-(0[1-9]|1[0-2])$') &&
          request.resource.data.keys().hasAll(['sharedDigest','personalDigest','sharedRevision','personalRevision']) &&
          request.resource.data.keys().hasOnly(['sharedDigest','personalDigest','sharedRevision','personalRevision']) &&
          digestString(request.resource.data.sharedDigest) && digestString(request.resource.data.personalDigest) &&
          request.resource.data.sharedRevision == get(/databases/$(database)/documents/households/$(household)/dailyTrials/$(trial)).data.revision &&
          request.resource.data.personalRevision == get(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial)).data.revision &&
          exists(/databases/$(database)/documents/households/$(household)/normalizedMonthIndexes/$(trial)/months/$(month)) &&
          exists(/databases/$(database)/documents/households/$(household)/private/$(uid)/normalizedMonthIndexes/$(trial)/months/$(month));
      }
      function readModeApproval(trial,uid) {
        let d = request.resource.data;
        return d.keys().hasAll(['trial','sharedRevision','personalRevision','sharedDigest']) &&
          d.keys().hasOnly(['trial','sharedRevision','personalRevision','sharedDigest','previous']) &&
          d.trial == trial && digestString(d.sharedDigest) && validReadPrevious(trial,uid,d) &&
          d.sharedRevision == get(/databases/$(database)/documents/households/$(household)/dailyTrials/$(trial)).data.revision &&
          d.personalRevision == get(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial)).data.revision &&
          !exists(/databases/$(database)/documents/households/$(household)/normalizedReadModes/$(trial));
      }
      function matchingReadApproval(trial,uid,d) {
        let a = get(/databases/$(database)/documents/households/$(household)/private/$(uid)/normalizedReadApprovals/$(trial)).data;
        return a.trial == trial && a.sharedRevision == d.sharedRevision && a.sharedDigest == d.sharedDigest &&
          a.get('previous','') == d.get('previous','') && validReadPrevious(trial,uid,d) &&
          a.personalRevision == get(/databases/$(database)/documents/households/$(household)/private/$(uid)/dailyTrials/$(trial)).data.revision;
      }
      match /private/{uid}/normalizedReadApprovals/{trial} {
        allow get: if isMember(household) && request.auth.uid == uid;
        allow create, update: if isMember(household) && request.auth.uid == uid && dailyWritable(trial) && readModeApproval(trial,uid);
      }
      match /normalizedReadModes/{trial} {
        allow get: if isMember(household);
        allow create: if isOwner(household) && dailyWritable(trial) &&
          request.resource.data.keys().hasAll(['trial','sharedRevision','sharedDigest']) &&
          request.resource.data.keys().hasOnly(['trial','sharedRevision','sharedDigest','previous']) &&
          request.resource.data.trial == trial && digestString(request.resource.data.sharedDigest) &&
          request.resource.data.sharedRevision == get(/databases/$(database)/documents/households/$(household)/dailyTrials/$(trial)).data.revision &&
          matchingReadApproval(trial,membership(household).ownerUid,request.resource.data) &&
          matchingReadApproval(trial,membership(household).partnerUid,request.resource.data);
      }
      match /migrationControl/lock {
        allow get: if isMember(household);
        allow update: if isOwner(household) && ((resource.data.mode == 'consent' && initialCutover()) || (resource.data.mode == 'rolloverConsent' && (request.resource.data.trial == resource.data.trial ? cancelRollover() : rolloverCutover())) || (resource.data.mode == 'daily' && (request.resource.data.mode == 'daily' ? upgradeCatalog() : beginRollover())) || (resource.data.mode == 'restoreConsent' && finishRecovery()));
      }
 `
 const legacy=original.replace('allow create: if isOwner(household) && validPlan()', 'allow create: if legacyWritable() && isOwner(household) && validPlan()')
  .replace('allow update: if isMember(household) && validPlan()', 'allow update: if legacyWritable() && isMember(household) && validPlan()')
  .replace('allow create: if isMember(household) && request.auth.uid == uid &&','allow create: if legacyWritable() && isMember(household) && request.auth.uid == uid &&')
  .replace('allow update: if isMember(household) && request.auth.uid == uid &&','allow update: if legacyWritable() && isMember(household) && request.auth.uid == uid &&')
 if((legacy.match(/if legacyWritable\(\)/g)??[]).length!==4)throw Error('Legacy write gates incomplete')
 return legacy.replace(marker,()=>gate+trialRules+'\n'+marker)
}
