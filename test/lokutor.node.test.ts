import type { IAuthenticateGeneric, ICredentialTestRequest, IExecuteFunctions } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { Lokutor } from '../nodes/Lokutor/Lokutor.node';
import { LokutorApi } from '../credentials/LokutorApi.credentials';

type Params = Record<string, unknown>;
interface Req {
	url: string;
	method: string;
	body: Buffer & Record<string, string>;
	headers: Record<string, string>;
}

function makeContext(params: Params, requestImpl: (opts: Req) => Promise<unknown>, binary?: Buffer) {
	const calls: Req[] = [];
	const ctx = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getNode: () => ({ name: 'Lokutor', type: 'lokutor', typeVersion: 1 }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: vi.fn(async (_cred: string, opts: Req) => {
				calls.push(opts);
				return requestImpl(opts);
			}),
			prepareBinaryData: vi.fn(async (buf: Buffer, fileName: string, mimeType: string) => ({
				data: buf.toString('base64'),
				fileName,
				mimeType,
			})),
			assertBinaryData: vi.fn(),
			getBinaryDataBuffer: vi.fn(async () => binary ?? Buffer.alloc(0)),
		},
	} as unknown as IExecuteFunctions;
	return { ctx, calls };
}

const node = new Lokutor();
const wav = Buffer.from('RIFFwavedata');

describe('Lokutor node', () => {
	it('text to speech returns WAV as binary', async () => {
		const { ctx, calls } = makeContext(
			{ operation: 'textToSpeech', text: 'Hola', voice: 'F1', language: 'es', binaryPropertyNameOut: 'data', ttsOptions: {} },
			async () => wav,
		);
		const [out] = await node.execute.call(ctx);
		expect(calls[0].url).toBe('https://api.lokutor.com/tts/synthesize');
		expect(calls[0].body).toEqual({ text: 'Hola', voice: 'F1', language: 'es' });
		expect(out[0].binary!.data.mimeType).toBe('audio/wav');
		expect(Buffer.from(out[0].binary!.data.data, 'base64').equals(wav)).toBe(true);
		expect(out[0].json).toMatchObject({ voice: 'F1', language: 'es', characters: 4 });
	});

	it('uses the clone voice id when given and refuses over-long text', async () => {
		const ok = makeContext(
			{ operation: 'textToSpeech', text: 'x', voice: 'F1', language: 'en', binaryPropertyNameOut: 'data', ttsOptions: { cloneVoiceId: 'clone_abc' } },
			async () => wav,
		);
		await node.execute.call(ok.ctx);
		expect(ok.calls[0].body.voice).toBe('clone_abc');

		const long = makeContext(
			{ operation: 'textToSpeech', text: 'x'.repeat(5001), voice: 'F1', language: 'en', binaryPropertyNameOut: 'data', ttsOptions: {} },
			async () => wav,
		);
		await expect(node.execute.call(long.ctx)).rejects.toThrow(/5,000/);
		expect(long.calls).toHaveLength(0);
	});

	it('speech to text sends multipart and maps words and speakers', async () => {
		const response = JSON.stringify({
			language_code: 'eng',
			text: 'Hello there.',
			words: [
				{ text: 'hello', start: 0.1, end: 0.5, type: 'word', speaker_id: 'speaker_0' },
				{ text: ' ', start: 0.5, end: 0.6, type: 'spacing', speaker_id: 'speaker_0' },
				{ text: 'there', start: 0.6, end: 1.0, type: 'word', speaker_id: 'speaker_1' },
			],
		});
		const { ctx, calls } = makeContext(
			{ operation: 'speechToText', binaryPropertyName: 'data', sttOptions: { languageCode: 'en', diarize: true, numSpeakers: 2 } },
			async () => response,
			wav,
		);
		const [out] = await node.execute.call(ctx);
		expect(calls[0].url).toBe('https://api.lokutor.com/v1/speech-to-text');
		const body = calls[0].body.toString('latin1');
		expect(calls[0].headers['Content-Type']).toMatch(/^multipart\/form-data; boundary=/);
		expect(body).toContain('name="language_code"\r\n\r\nen');
		expect(body).toContain('name="diarize"\r\n\r\ntrue');
		expect(body).toContain('name="num_speakers"\r\n\r\n2');
		expect(body).toContain('name="file"; filename="audio.wav"');
		expect(body).toContain('RIFFwavedata');
		expect(out[0].json).toMatchObject({
			text: 'Hello there.',
			language: 'en',
			durationSeconds: 1.0,
			speakers: ['speaker_0', 'speaker_1'],
		});
		expect((out[0].json.words as Array<{ speaker: string }>).map((w) => w.speaker)).toEqual(['speaker_0', 'speaker_1']);
	});

	it('speech to text without options returns text only', async () => {
		const { ctx } = makeContext(
			{ operation: 'speechToText', binaryPropertyName: 'data', sttOptions: {} },
			async () => ({ text: 'ok', language_code: 'spa', words: [] }),
			wav,
		);
		const [out] = await node.execute.call(ctx);
		expect(out[0].json.text).toBe('ok');
		expect(out[0].json.language).toBe('es');
		expect(out[0].json.words).toBeUndefined();
	});
});

describe('LokutorApi credentials', () => {
	it('sends a bearer header and tests against an authenticated endpoint', () => {
		const c = new LokutorApi();
		expect((c.authenticate as IAuthenticateGeneric).properties.headers?.Authorization).toBe('=Bearer {{$credentials.apiKey}}');
		expect((c.test as ICredentialTestRequest).request.url).toBe('/pronunciation-dictionaries');
	});
});
