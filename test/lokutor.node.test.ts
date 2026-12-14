import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	IExecuteFunctions,
	ILoadOptionsFunctions,
} from 'n8n-workflow';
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

function makeContext(
	params: Params,
	requestImpl: (opts: Req) => Promise<unknown>,
	binary?: Buffer,
) {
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
			{
				operation: 'textToSpeech',
				text: 'Hola',
				voice: 'F1',
				language: 'es',
				binaryPropertyNameOut: 'data',
				ttsOptions: {},
			},
			async () => wav,
		);
		const [out] = await node.execute.call(ctx);
		expect(calls[0].url).toBe('https://api.lokutor.com/tts/synthesize');
		expect(calls[0].body).toEqual({ text: 'Hola', voice: 'F1', language: 'es' });
		expect(out[0].binary!.data.mimeType).toBe('audio/wav');
		expect(Buffer.from(out[0].binary!.data.data, 'base64').equals(wav)).toBe(true);
		expect(out[0].json).toMatchObject({
			voice: 'F1',
			language: 'es',
			format: 'wav',
			characters: 4,
		});
		expect(out[0].binary!.data.fileName).toBe('speech.wav');
	});

	it('text to speech sends format, dictionaries, pronunciations and temperature', async () => {
		const { ctx, calls } = makeContext(
			{
				operation: 'textToSpeech',
				text: 'Abre WhatsApp 👋',
				voice: 'F1',
				language: 'es',
				binaryPropertyNameOut: 'audio',
				ttsOptions: {
					outputFormat: 'mp3',
					dictionaryIds: ['d1', 'd2'],
					pronunciations: {
						entry: [
							{ term: 'WhatsApp', sayAs: 'Guatsáp' },
							{ term: ' ', sayAs: '' },
						],
					},
					temperature: 0.5,
				},
			},
			async () => wav,
		);
		const [out] = await node.execute.call(ctx);
		expect(calls[0].body).toEqual({
			text: 'Abre WhatsApp 👋',
			voice: 'F1',
			language: 'es',
			output_format: 'mp3',
			dictionary_ids: ['d1', 'd2'],
			pronunciations: [{ term: 'WhatsApp', say_as: { es: 'Guatsáp' } }],
			temperature: 0.5,
		});
		expect(out[0].binary!.audio.mimeType).toBe('audio/mpeg');
		expect(out[0].binary!.audio.fileName).toBe('speech.mp3');
		expect(out[0].json.characters).toBe(15); // the emoji is one character, as the API counts
	});

	it('uses the clone voice id when given and refuses over-long text', async () => {
		const ok = makeContext(
			{
				operation: 'textToSpeech',
				text: 'x',
				voice: 'F1',
				language: 'en',
				binaryPropertyNameOut: 'data',
				ttsOptions: { cloneVoiceId: 'clone_abc' },
			},
			async () => wav,
		);
		await node.execute.call(ok.ctx);
		expect(ok.calls[0].body.voice).toBe('clone_abc');

		const long = makeContext(
			{
				operation: 'textToSpeech',
				text: 'x'.repeat(5001),
				voice: 'F1',
				language: 'en',
				binaryPropertyNameOut: 'data',
				ttsOptions: {},
			},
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
			{
				operation: 'speechToText',
				binaryPropertyName: 'data',
				sttOptions: { languageCode: 'en', diarize: true, numSpeakers: 2 },
			},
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
		expect(body).toContain('name="file"; filename="audio"');
		expect(body).toContain('RIFFwavedata');
		expect(out[0].json).toMatchObject({
			text: 'Hello there.',
			language: 'en',
			durationSeconds: 1.0,
			speakers: ['speaker_0', 'speaker_1'],
		});
		expect((out[0].json.words as Array<{ speaker: string }>).map((w) => w.speaker)).toEqual([
			'speaker_0',
			'speaker_1',
		]);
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

describe('Lokutor node vocabulary', () => {
	it('speech to text with vocabulary uses /stt/transcribe with keyterms and dictionaries', async () => {
		const { ctx, calls } = makeContext(
			{
				operation: 'speechToText',
				binaryPropertyName: 'data',
				sttOptions: {
					languageCode: 'es',
					keyterms: 'Etxeberria, Invisalign,, Clínica Sol',
					dictionaryIds: ['d1'],
				},
			},
			async () => JSON.stringify({ text: 'Soy Etxeberria', language: 'es', duration_seconds: 1.5 }),
			wav,
		);
		const [out] = await node.execute.call(ctx);
		expect(calls[0].url).toBe('https://api.lokutor.com/stt/transcribe');
		const body = calls[0].body.toString('utf8');
		expect(body).toContain('name="language"\r\n\r\nes');
		expect(body).toContain('name="keyterms"\r\n\r\nEtxeberria,Invisalign,Clínica Sol');
		expect(body).toContain('name="dictionary_ids"\r\n\r\nd1');
		expect(body).toContain('name="audio"; filename="audio"');
		expect(out[0].json).toEqual({ text: 'Soy Etxeberria', language: 'es', durationSeconds: 1.5 });
	});

	it('refuses vocabulary together with word timestamps', async () => {
		const { ctx, calls } = makeContext(
			{
				operation: 'speechToText',
				binaryPropertyName: 'data',
				sttOptions: { keyterms: 'Lokutor', includeWords: true },
			},
			async () => ({}),
			wav,
		);
		await expect(node.execute.call(ctx)).rejects.toThrow(/cannot be combined/);
		expect(calls).toHaveLength(0);
	});

	it('lists dictionaries for the pickers, the default one marked', async () => {
		const ctx = {
			helpers: {
				httpRequestWithAuthentication: vi.fn(async () => ({
					dictionaries: [
						{ id: 'b', name: 'Brands', is_default: true },
						{ id: 'a', name: 'Agents' },
					],
				})),
			},
		} as unknown as ILoadOptionsFunctions;
		const options = await node.methods.loadOptions.getDictionaries.call(ctx);
		expect(options).toEqual([
			{ name: 'Agents', value: 'a' },
			{ name: 'Brands (default, always applied)', value: 'b' },
		]);
	});
});

describe('LokutorApi credentials', () => {
	it('sends a bearer header and tests against an endpoint any valid key may call', () => {
		const c = new LokutorApi();
		expect((c.authenticate as IAuthenticateGeneric).properties.headers?.Authorization).toBe(
			'=Bearer {{$credentials.apiKey}}',
		);
		expect((c.test as ICredentialTestRequest).request).toMatchObject({
			url: '/ws-ticket',
			method: 'POST',
		});
	});
});
