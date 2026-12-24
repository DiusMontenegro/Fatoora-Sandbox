# Promote a verified image to Render

## Retain the candidate

In the client repository, select **Actions → CI → Run workflow** on the intended application revision. A successful manual run exports the Linux image that passed the Docker smoke tests, security scans and final ticket check. The artifact contains `image.tar` and `candidate.json` for seven days. Push and pull-request runs keep verification read-only and discard the image.

Open the completed run. Verify its repository, full commit SHA, successful conclusion and printed **Built image identity**. Download the artifact for that run and attempt. Extract it into a new directory outside the repository. If it expires, run the gate again and review the new candidate.

## Publish after approval

Use Bash, Skopeo, sha256sum and jq in the extracted directory. Set `APPROVED_SHA`, `APPROVED_IMAGE_ID` and `ARCHIVE_SHA256` from the reviewed CI run. The export step prints the archive checksum after the gate succeeds. Set `IMAGE_REPOSITORY` to the approved fully qualified registry repository, with no tag or digest. Authenticate Skopeo to that registry using the client's credential mechanism.

```bash
set -euo pipefail
: "${APPROVED_SHA:?}" "${APPROVED_IMAGE_ID:?}" "${IMAGE_REPOSITORY:?}" "${ARCHIVE_SHA256:?}"
jq -e --arg sha "$APPROVED_SHA" --arg id "$APPROVED_IMAGE_ID" \
  '.sha == $sha and .imageId == $id' candidate.json
printf '%s  image.tar\n' "$ARCHIVE_SHA256" | sha256sum --check --strict
skopeo inspect --config docker-archive:image.tar | jq -e '.os == "linux" and .architecture == "amd64"'
skopeo copy --digestfile pushed.digest docker-archive:image.tar "docker://$IMAGE_REPOSITORY:$APPROVED_SHA"
```

Use the manifest digest returned by that copy. Compare the registry image configuration byte-for-byte with the archived configuration, which includes the ordered root filesystem layer hashes. This check works across Docker image stores. [Skopeo image copy](https://github.com/containers/skopeo/blob/main/docs/skopeo-copy.1.md)

```bash
set -euo pipefail
PUSH_DIGEST=$(cat pushed.digest)
[[ "$PUSH_DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]]
reference="$IMAGE_REPOSITORY@$PUSH_DIGEST"
skopeo inspect --config --raw docker-archive:image.tar > archived.config
skopeo inspect --config --raw "docker://$reference" > published.config
cmp archived.config published.config
printf 'Verified Render image: %s\n' "$reference"
```

## Approve and apply

For trusted ingress, repeat the hosted export and private SHA-only promotion on the reviewed T11 revision. Do not overwrite a tag or reuse the T10 image as a public fallback. Retain previous evidence. Record the Worker source revision alongside the digest; its code is deployed separately, not by deploying the image. Recheck pooled reader privileges without changing data.

After separate approvals:

- Validate the [cost and traffic checks](../deployment-readiness.md#3-public-traffic-and-abuse-controls). Use only a separate GHCR credential with `read:packages`. Keep the package private, one Free Ohio web instance, and no automatic sync. Configure the shared secret out of band, never in Git, build arguments, URLs or logs.
- Verify the actual Render hostname belongs to this service and matches both [pinned Worker source](../../edge/worker.ts) and [configuration](../../edge/wrangler.json). Stop on mismatch; review and retest a corrected pin before providing any secret. Withhold public Worker routing until secret bindings and direct denial are confirmed. Use only the Free workers.dev route and the matching reviewed revision.
- Smoke: valid anonymous origin health must check both dependencies; deny direct dashboard, asset, data routes and generation even with spoofed forwarding headers. Through the Worker verify 429/recovery, no generation, both layouts, paging, QR, refresh and verification. Check logs for redaction, cold and warm latency and actual quota consumption. Local tests are not hosted acceptance.
- For rotation or failure, close Worker access first. Suspend the origin if necessary. Restore a known compatible protected image, Worker and secret pair under rollback approval, or withdraw both on first launch. Verify denial during mismatches and rerun smoke before reopening. Do not remove the required flag, weaken health checks or change database history.

1. Use a dedicated deployment branch for the client's `render.yaml`. For an existing Blueprint, first confirm **Settings → Auto Sync → No**. Require review on that branch. Set the service name and replace `image.url` with the verified reference from the final command. For a private image, set `image.creds.fromRegistryCreds.name` to a read-only registry credential configured in Render. [Blueprint image fields](https://render.com/docs/blueprint-spec)
2. Record the CI run and attempt, application SHA, image ID, verified registry reference, target service and previous healthy digest in the release record. Obtain approval for this specific deployment and any migrations.
3. For a new service, create a Blueprint from the deployment branch, enter the dedicated sandbox's pooled database URL as a secret and review the first sync before applying it. Never connect this demo to a production database. Follow the [read-only deployment checklist](../deployment-readiness.md). Set **Auto Sync → No** before further branch updates. For later releases, review the pending changes and select **Manual Sync**. Image-backed services pull the selected digest directly. [Manual Blueprint sync](https://render.com/docs/infrastructure-as-code#disabling-automatic-sync) · [Render image deployment](https://render.com/docs/deploying-an-image)
4. Check that the live deploy references the approved digest and that `GET /api/health` returns 200 with both checks reporting `ok`. Record the deploy and health result.

**Existing Git-backed services** need a separate image-backed service. Plan and approve creation, health verification, traffic cutover and recovery before migrating a live client. [Render Docker runtime migration](https://render.com/tutorials/advanced-blueprint-patterns/docker-and-image-runtimes)

**Rollback** requires the previously recorded digest to remain available in the registry. Confirm database compatibility, obtain rollback approval, restore that digest on the deployment branch and manually sync. Verify the live digest and health again.
