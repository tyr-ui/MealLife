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
