import { readJson } from '@/lib/server/request-body';
import { authenticate } from '@/lib/server/auth';
import { answer, RequestError } from '@/lib/server/db';
import { getProfile, profileFields, saveAvatar, saveProfile } from '@/lib/server/profiles';
import { requireActiveMember } from '@/lib/server/member-settings';
import { uploadedWebp } from '@/lib/server/uploaded-image';
import { limitRequest } from '@/lib/server/request-limits';

async function activeProfileOwner(request:Request) {
  const did = await authenticate(request);
  await requireActiveMember(did);
  return did;
}

export function GET(request: Request) {
  return answer(async () => ({ profile: await getProfile(await activeProfileOwner(request)) }));
}

export function PUT(request: Request) {
  return answer(async () => {
    const did = await activeProfileOwner(request);
    const result = profileFields.safeParse(await readJson(request));
    if (!result.success) throw new RequestError(result.error.issues[0]?.message ?? 'Check your profile details.',400);
    return { profile: await saveProfile(did,result.data) };
  });
}

export function POST(request: Request) {
  return answer(async () => {
    const did = await activeProfileOwner(request);
    await limitRequest(did,'image-upload');
    const image = await uploadedWebp(request,{maxBytes:3*1048576,width:256,height:256,quality:78});
    if (image.length > 90000) throw new RequestError('Choose a simpler profile image.',413);
    return { profile: await saveAvatar(did,image) };
  });
}

export function DELETE(request: Request) {
  return answer(async () => ({ profile: await saveAvatar(await activeProfileOwner(request),null) }));
}
