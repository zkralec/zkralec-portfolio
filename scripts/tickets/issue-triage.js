const multiplePeople = /\b(?:(?:all|both|multiple|several|many|two|three|four|five|six|seven|eight|nine|ten|[2-9]|[1-9]\d+)\s+(?:users|people|coworkers|employees|staff)|everyone)\b/i;
const sharedNetwork = /\b(?:(?:same|shared)\s+(?:[\w-]+\s+){0,3}|(?:office|corporate|branch|campus)\s+)(?:wi[-‑ ]?fi|network|wlan|lan|vpn)\b/i;
const connectivityLoss = /\b(?:disconnect(?:s|ed|ing|ions?)?|(?:lose|loses|lost|losing)\s+(?:their\s+)?(?:[\w-]+\s+){0,3}connect(?:ion|ivity)|(?:cannot|can['’]t|unable to|could not)\s+(?:connect|reconnect)|(?:connection|vpn|network|wi[-‑ ]?fi) drops?|outage)\b/i;
const connectivitySubject = /\b(?:vpn|wi[-‑ ]?fi|network|internet|connectivity|connection)\b/i;
const sharedComponentFailure = /\b(?:vpn gateway|(?:office|corporate|branch|campus|shared)\s+(?:wi[-‑ ]?fi|network|router|switch|access point|firewall))\s+(?:(?:is|went|has gone|has)\s+)?(?:down|offline|failed|stopped responding|outage)\b/i;
const uncertainOrNegated = /\b(?:if|whether|maybe|might|possibly|no|not|never)\b/i;
const staysConnected = /\b(?:unaffected|(?:stay|stays|stayed|remain|remains) connected)\b/i;
const vpnSubject = /\bvpn\b/i;
const contrastingClause = /\s+\b(?:while|whereas|but|although|though)\b\s+|;/i;
const sharedNetworkLocation = new RegExp(String.raw`^,?\s*(?:on|using|connected to)\s+(?:the\s+)?${sharedNetwork.source}(?:\s*,\s*|\s+)`, 'i');
const sharedLossPredicate = new RegExp(String.raw`^(?:(?:all|both|also|still|simultaneously|repeatedly|are|were|have|had|been|keep|kept|started|to|experience|experienced|experiencing|report|reported)\s+)*(?:(?:vpn|wi[-‑ ]?fi|internet)\s+)?${connectivityLoss.source}`, 'i');
const affectedPredicate = /^(?:(?:are|were)\s+(?:also\s+)?|also\s+)affected\b/i;

const deviceName = String.raw`(?:laptop|desktop|computer|device|workstation|phone|tablet)`;
const managedEndpoint = String.raw`managed\s+(?:${deviceName}|(?:vpn\s+)?client)`;
const managedEndpointMention = new RegExp(String.raw`\b${managedEndpoint}\b`, 'i');
const isolatedEndpoint = new RegExp(String.raw`\bonly\s+(?:on\s+)?(?:(?:my|this|one|a|the)\s+)?(?:${managedEndpoint}|vpn\s+client)\b`, 'i');
const otherDevice = String.raw`(?:another|(?:my|the) other)\s+(?:managed\s+)?${deviceName}`;
const workingComparison = new RegExp(String.raw`\b(?:${otherDevice}\b[^.!?]*\b(?:works|stays connected|remains connected)|(?:works|stays connected|remains connected)\s+on\s+${otherDevice})\b`, 'i');
const afterClientUpdate = /\bafter\s+(?:(?:a|the|my)\s+)?(?:recent\s+)?(?:vpn\s+)?client update\b/i;
const clientUpdate = /\bclient update\b/i;
const vpnClientUpdate = /\bvpn client update\b/i;
const deviceGroup = String.raw`(?:managed\s+)?(?:laptops|desktops|computers|devices|workstations|phones|tablets|clients)`;
const updateReference = String.raw`(?:(?:a|the|that|this)\s+)?(?:recent\s+)?(?:(?:vpn\s+)?client\s+)?update`;
const updatedDevices = String.raw`${deviceGroup}\s+(?:that\s+(?:installed|received|applied)\s+|(?:running|with)\s+)${updateReference}\b`;
const devicesReportLoss = String.raw`(?:(?:also|still|now|have|are|were|been|keep)\s+)*(?:${connectivityLoss.source}|affected\b)`;
const limitedToUpdatedDevices = new RegExp([
  String.raw`\b(?:failures?|disconnects?|disconnections?)\s+(?:(?:are|were|have been)\s+)?(?:limited|restricted|confined)\s+to\s+${updatedDevices}`,
  String.raw`\bonly\s+${updatedDevices}\s+${devicesReportLoss}`,
].join('|'), 'i');
const unupdatedDevicesAffected = new RegExp(String.raw`\b${deviceGroup}\s+(?:with and\s+)?without\s+${updateReference}\s+${devicesReportLoss}`, 'i');
const acrossClientVersions = new RegExp(String.raw`\b(?:on|across)\s+${deviceGroup}\s+with and without\s+${updateReference}\b`, 'i');

const accountObject = String.raw`(?:(?:a|an|my|the|our|their|your|his|her)\s+)?account`;
const afterAccountReset = new RegExp(String.raw`\b(?:after|since|following)\s+(?:[\w-]+\s+){0,4}(?:account\s+(?:(?:was|got|has been|had been)\s+)?reset|reset(?:ting)?\s+${accountObject})\b`, 'i');
const completedAccountReset = new RegExp(String.raw`\b(?:account\s+(?:was|got|has been|had been)\s+reset|(?:I|we|they|IT|support|admin|administrator)\s+reset\s+${accountObject})\b`, 'i');
const mfa = String.raw`(?:MFA|multi[- ]factor authentication)`;
const mfaEnrollment = String.raw`${mfa}\s+(?:re[- ]?)?enroll?ment`;
const enrollInMfa = String.raw`(?:re[- ]?)?enroll?(?:ing)?\s+(?:in|for)\s+${mfa}`;
const mfaEnrollmentFailure = new RegExp([
  String.raw`\b${mfaEnrollment}\s+(?:(?:screen|page)\s+)?(?:(?:now|still|keeps?|has|is)\s+)*(?:fail(?:s|ed|ing|ures?)?|errors?|(?:returns?|shows?|displays?|throws?)\s+(?:an?\s+)?error)\b`,
  String.raw`\b(?:cannot|can['’]t|could not|couldn['’]t|unable to|failed to)\s+(?:(?:complete|finish)\s+(?:(?:my|the|their)\s+)?${mfaEnrollment}|${enrollInMfa})\b`,
  String.raw`\b(?:error|failure)\s+(?:when|while|during)\s+(?:(?:I|we|they)\s+(?:try to\s+)?|trying to\s+)?(?:${enrollInMfa}|${mfaEnrollment})\b`,
].join('|'), 'i');

function readDescription(node) {
  if (node?.type === 'text') {
    return node.text ?? '';
  }
  if (node?.type === 'hardBreak') {
    return '\n';
  }
  if (!Array.isArray(node?.content)) {
    return '';
  }

  // Jira REST v3 returns descriptions as Atlassian Document Format. Join inline text runs
  // without inserting spaces, since marks such as bold can split a line into several nodes.
  // Keep separate blocks apart so the rule does not combine unrelated details into evidence.
  const separator = ['paragraph', 'heading', 'codeBlock'].includes(node.type) ? '' : '\n';
  return node.content.map(readDescription).join(separator);
}

function describesSharedImpact(detail, summaryReportsConnectivityLoss) {
  // The affected people, network, and loss must describe the same event. This allows a
  // comparison in the same sentence without treating observers as affected users.
  return detail.split(contrastingClause).some(clause => {
    const people = clause.match(multiplePeople);
    if (!people || !sharedNetwork.test(clause) || staysConnected.test(clause)) {
      return false;
    }

    const beforePeople = clause.slice(0, people.index);
    const afterPeople = clause.slice(people.index + people[0].length).trimStart();
    const predicate = afterPeople.replace(sharedNetworkLocation, '');
    return sharedLossPredicate.test(predicate)
      || (summaryReportsConnectivityLoss && affectedPredicate.test(predicate))
      || (/\b(?:for|affecting)\s+$/i.test(beforePeople) && connectivityLoss.test(beforePeople));
  });
}

function findNetworkMatch(details, summaryReportsConnectivityLoss) {
  for (const detail of details) {
    if (detail.endsWith('?') || uncertainOrNegated.test(detail)) {
      continue;
    }
    if (sharedComponentFailure.test(detail) && !staysConnected.test(detail)) {
      return {
        team: 'Network Operations',
        evidence: detail,
        rationale: 'Network Operations owns failures in shared connectivity components.',
      };
    }
    if (describesSharedImpact(detail, summaryReportsConnectivityLoss)) {
      return {
        team: 'Network Operations',
        evidence: detail,
        rationale: 'Network Operations owns connectivity disruptions affecting multiple people on a shared network.',
      };
    }
  }
}

function confirmsUnupdatedDevicesFail(detail) {
  if (detail.endsWith('?') || uncertainOrNegated.test(detail)) {
    return false;
  }
  return detail.split(contrastingClause).some(clause => {
    if (staysConnected.test(clause)) {
      return false;
    }
    const versions = clause.match(acrossClientVersions);
    return unupdatedDevicesAffected.test(clause)
      || (versions && connectivityLoss.test(clause.slice(0, versions.index)));
  });
}

function findEndpointEvidence(details, summaryReportsVpnLoss, canUseClientUpdate) {
  for (const [index, detail] of details.entries()) {
    if (detail.endsWith('?') || uncertainOrNegated.test(detail)) {
      continue;
    }
    // An explicit report that only updated laptops fail is evidence even when the
    // reporter describes the affected group instead of naming a single managed laptop.
    if (canUseClientUpdate && limitedToUpdatedDevices.test(detail)) {
      return detail;
    }

    // In a sentence with a working comparison, look for the managed endpoint in the
    // part that reports the failure.
    const comparison = detail.match(workingComparison);
    const failure = comparison ? detail.slice(0, comparison.index) : detail;
    if (staysConnected.test(failure) || !connectivityLoss.test(failure)
      || !(summaryReportsVpnLoss || vpnSubject.test(failure))) {
      continue;
    }
    if (isolatedEndpoint.test(failure)) {
      return detail;
    }
    if (!managedEndpointMention.test(failure)) {
      continue;
    }

    // A device mention alone is too weak. Look for a successful comparison in this
    // statement or the next one, or a VPN client update tied to the failure.
    if (comparison) {
      return detail;
    }
    const nextDetail = details[index + 1];
    if (nextDetail && !nextDetail.endsWith('?') && !uncertainOrNegated.test(nextDetail)
      && workingComparison.test(nextDetail)) {
      return `${detail} ${nextDetail}`;
    }
    if (canUseClientUpdate && afterClientUpdate.test(failure)) {
      return detail;
    }
  }
}

function findIdentityMatch(descriptionDetails, summary) {
  const summaryReportsReset = !summary.trimEnd().endsWith('?') && !uncertainOrNegated.test(summary)
    && (afterAccountReset.test(summary) || completedAccountReset.test(summary));
  for (const [index, detail] of descriptionDetails.entries()) {
    // Match a failure tied to enrollment so a sign-in reference or an unrelated
    // failure elsewhere in the sentence does not count. Check the lead-in for
    // uncertainty, while allowing phrases such as "could not enroll in MFA".
    const failure = detail.match(mfaEnrollmentFailure);
    if (!failure || detail.endsWith('?') || uncertainOrNegated.test(detail.slice(0, failure.index))) {
      continue;
    }

    // The reset may be in the summary or an adjacent description sentence. Quote
    // the actual enrollment error so the analyst can verify it in the issue.
    const previousDetail = descriptionDetails[index - 1];
    const followsReset = summaryReportsReset || afterAccountReset.test(detail)
      || (previousDetail && !previousDetail.endsWith('?') && !uncertainOrNegated.test(previousDetail)
        && completedAccountReset.test(previousDetail));
    if (followsReset) {
      return {
        team: 'Identity & Access',
        evidence: detail,
        rationale: 'Identity & Access owns MFA enrollment failures after account resets.',
      };
    }
  }
}

function splitDetails(text) {
  return text.split(/(?<=[.!?])\s+|\n+/).map(detail => detail.trim());
}

function askAboutConflict(network, endpoint, identity, canUseClientUpdate) {
  // Ask which condition the failure follows: the network, the device or client,
  // or the account. The update comparison applies only when the issue reports one.
  if (network && endpoint && identity) {
    return 'Does MFA enrollment fail across devices and networks, or only on the affected network or managed device?';
  }
  if (network && endpoint) {
    return canUseClientUpdate && (afterClientUpdate.test(endpoint.evidence) || limitedToUpdatedDevices.test(endpoint.evidence))
      ? 'Do devices without the VPN client update also disconnect on the same network?'
      : 'Do other devices on the same network also disconnect when the managed device does?';
  }
  if (network && identity) {
    return 'Does MFA enrollment still fail after the account reset when tried on a different network?';
  }
  return 'Does MFA enrollment still fail after the account reset when tried on a different device?';
}

function recommendTeam({ summary, description }) {
  const descriptionText = typeof description === 'string' ? description : readDescription(description);
  const descriptionDetails = splitDetails(descriptionText);
  const details = [...descriptionDetails, ...splitDetails(summary)];
  const summaryReportsConnectivityLoss = !summary.trimEnd().endsWith('?') && !uncertainOrNegated.test(summary)
    && !staysConnected.test(summary) && connectivitySubject.test(summary) && connectivityLoss.test(summary);
  const summaryReportsVpnLoss = summaryReportsConnectivityLoss && vpnSubject.test(summary);

  const updateMention = summaryReportsVpnLoss ? clientUpdate : vpnClientUpdate;
  const reportsClientUpdate = details.some(detail => updateMention.test(detail));
  // A confirmed failure on unupdated devices rules out the update as the deciding
  // factor. A separate isolation or working-device comparison can still support Endpoint.
  const clientUpdateClarification = reportsClientUpdate && descriptionDetails.findLast(confirmsUnupdatedDevicesFail);
  const canUseClientUpdate = reportsClientUpdate && !clientUpdateClarification;
  const network = (clientUpdateClarification && findNetworkMatch([clientUpdateClarification], summaryReportsConnectivityLoss))
    || findNetworkMatch(details, summaryReportsConnectivityLoss);
  const endpointEvidence = findEndpointEvidence(details, summaryReportsVpnLoss, canUseClientUpdate);
  const endpoint = endpointEvidence && {
    team: 'Endpoint Support',
    evidence: endpointEvidence,
    rationale: 'Endpoint Support owns VPN failures isolated to a managed device or client.',
  };
  const identity = findIdentityMatch(descriptionDetails, summary);
  // The panel can recommend a team only when one ownership rule matches.
  const matches = [network, endpoint, identity].filter(Boolean);
  if (matches.length > 1) {
    return {
      status: 'conflict',
      competingEvidence: matches.map(({ team, evidence }) => ({ team, evidence })),
      question: askAboutConflict(network, endpoint, identity, canUseClientUpdate),
    };
  }
  if (matches.length === 1) {
    return { status: 'recommended', ...matches[0] };
  }

  // A VPN symptom alone does not establish who owns it. Ask about shared impact only
  // after checking the current issue for evidence that already supports a recommendation.
  if (summaryReportsVpnLoss) {
    return { status: 'neutral', question: 'Are other users on the same network affected?' };
  }
  return { status: 'neutral' };
}

export function loadIssueTriage(issueKey, requestJira, setResult) {
  let active = true;
  setResult({ status: 'loading' });

  async function load() {
    let result;
    try {
      // The frontend bridge uses the signed-in user's Jira permissions. This GET requests
      // only the evidence fields used by the panel.
      const response = await requestJira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=summary,description`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error('Jira issue read failed');
      }

      const issue = await response.json();
      if (typeof issue?.fields?.summary !== 'string') {
        throw new Error('Jira issue response is missing its summary');
      }
      result = recommendTeam(issue.fields);
    } catch {
      result = { status: 'unavailable' };
    }

    if (active) {
      setResult(result);
    }
  }

  void load();
  // Forge bridge requests cannot be aborted. Ignore the response if this issue panel
  // has already been replaced or closed while Jira was responding.
  return () => {
    active = false;
  };
}
