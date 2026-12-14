import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	JsonObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

const BASE_URL = 'https://api.lokutor.com';

const LANGUAGE_3_TO_1: Record<string, string> = {
	cat: 'ca',
	deu: 'de',
	eng: 'en',
	spa: 'es',
	eus: 'eu',
	fra: 'fr',
	glg: 'gl',
	ita: 'it',
	por: 'pt',
};

/** What each output format is delivered as: MIME type and file extension. */
const OUTPUT_FORMATS: Record<string, { mimeType: string; extension: string }> = {
	wav: { mimeType: 'audio/wav', extension: 'wav' },
	wav_16000: { mimeType: 'audio/wav', extension: 'wav' },
	wav_8000: { mimeType: 'audio/wav', extension: 'wav' },
	mp3: { mimeType: 'audio/mpeg', extension: 'mp3' },
	opus: { mimeType: 'audio/ogg', extension: 'ogg' },
	pcm: { mimeType: 'audio/pcm', extension: 'pcm' },
	ulaw_8000: { mimeType: 'audio/basic', extension: 'ulaw' },
	alaw_8000: { mimeType: 'audio/x-alaw-basic', extension: 'alaw' },
};

interface SttWord {
	text: string;
	start: number;
	end: number;
	type?: string;
	speaker_id?: string;
}

/** Builds a multipart/form-data body by hand, so the node needs no runtime dependency. */
function multipart(
	fields: Record<string, string>,
	file: { name: string; filename: string; contentType: string; data: Buffer },
): { body: Buffer; contentType: string } {
	const boundary = `----n8nLokutor${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
	const parts: Buffer[] = [];
	for (const [name, value] of Object.entries(fields)) {
		parts.push(
			Buffer.from(
				`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
			),
		);
	}
	const filename = file.filename.replace(/["\r\n]/g, '_');
	parts.push(
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
		),
		file.data,
		Buffer.from(`\r\n--${boundary}--\r\n`),
	);
	return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

/** A list of ids or words given as an array or as one comma-separated string. */
function toList(value: unknown): string[] {
	const items = Array.isArray(value) ? value : String(value ?? '').split(',');
	return items.map((v) => String(v).trim()).filter((v) => v !== '');
}

function parseJson(response: unknown): IDataObject {
	return (typeof response === 'string' ? JSON.parse(response) : response) as IDataObject;
}

export class Lokutor implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Lokutor',
		name: 'lokutor',
		icon: { light: 'file:lokutor.svg', dark: 'file:lokutor.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Text to speech and speech to text with Lokutor, in nine languages',
		defaults: {
			name: 'Lokutor',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'lokutorApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Speech', value: 'speech' }],
				default: 'speech',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['speech'] } },
				options: [
					{
						name: 'Text to Speech',
						value: 'textToSpeech',
						action: 'Convert text to speech',
						description: 'Turn text into an audio file',
					},
					{
						name: 'Speech to Text',
						value: 'speechToText',
						action: 'Transcribe speech to text',
						description: 'Transcribe an audio file',
					},
				],
				default: 'textToSpeech',
			},

			// ---- Text to Speech ----
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				description: 'The text to speak, at most 5,000 characters',
				displayOptions: { show: { resource: ['speech'], operation: ['textToSpeech'] } },
			},
			{
				displayName: 'Voice',
				name: 'voice',
				type: 'options',
				default: 'F1',
				description:
					'Voice slot. The speaker you hear depends on the language: each language has its own native speaker per slot.',
				displayOptions: { show: { resource: ['speech'], operation: ['textToSpeech'] } },
				options: [
					{ name: 'Claire (F1)', value: 'F1' },
					{ name: 'Emma (F3)', value: 'F3' },
					{ name: 'Ethan (M4)', value: 'M4' },
					{ name: 'Isabella (F5)', value: 'F5' },
					{ name: 'James (M1)', value: 'M1' },
					{ name: 'Lucas (M3)', value: 'M3' },
					{ name: 'Maria (F4)', value: 'F4' },
					{ name: 'Noah (M5)', value: 'M5' },
					{ name: 'Oliver (M2)', value: 'M2' },
					{ name: 'Sophie (F2)', value: 'F2' },
				],
			},
			{
				displayName: 'Language',
				name: 'language',
				type: 'options',
				default: 'en',
				displayOptions: { show: { resource: ['speech'], operation: ['textToSpeech'] } },
				options: [
					{ name: 'Basque', value: 'eu' },
					{ name: 'Catalan', value: 'ca' },
					{ name: 'English', value: 'en' },
					{ name: 'French', value: 'fr' },
					{ name: 'Galician', value: 'gl' },
					{ name: 'German', value: 'de' },
					{ name: 'Italian', value: 'it' },
					{ name: 'Portuguese', value: 'pt' },
					{ name: 'Spanish', value: 'es' },
				],
			},
			{
				displayName: 'Put Output in Field',
				name: 'binaryPropertyNameOut',
				type: 'string',
				default: 'data',
				required: true,
				description: 'Name of the binary field the audio is written to',
				displayOptions: { show: { resource: ['speech'], operation: ['textToSpeech'] } },
			},
			{
				displayName: 'Options',
				name: 'ttsOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['speech'], operation: ['textToSpeech'] } },
				options: [
					{
						displayName: 'Clone Voice ID',
						name: 'cloneVoiceId',
						type: 'string',
						default: '',
						placeholder: 'clone_...',
						description:
							'A cloned voice from your account (Voices page of the dashboard). When set, it replaces the Voice above.',
					},
					{
						displayName: 'File Name',
						name: 'fileName',
						type: 'string',
						default: '',
						placeholder: 'speech.wav',
						description:
							'Name of the output file. Defaults to speech with the extension of the output format.',
					},
					{
						displayName: 'Output Format',
						name: 'outputFormat',
						type: 'options',
						default: 'wav',
						options: [
							{ name: 'A-Law 8 kHz (Telephony)', value: 'alaw_8000' },
							{ name: 'MP3 44.1 kHz 128 Kbps', value: 'mp3' },
							{ name: 'Opus (Ogg) 48 kHz', value: 'opus' },
							{ name: 'PCM 44.1 kHz (Raw, No Header)', value: 'pcm' },
							{ name: 'WAV 16 kHz', value: 'wav_16000' },
							{ name: 'WAV 44.1 kHz', value: 'wav' },
							{ name: 'WAV 8 kHz', value: 'wav_8000' },
							{ name: 'μ-Law 8 kHz (Telephony)', value: 'ulaw_8000' },
						],
					},
					{
						displayName: 'Pronunciation Dictionary Names or IDs',
						name: 'dictionaryIds',
						type: 'multiOptions',
						typeOptions: { loadOptionsMethod: 'getDictionaries' },
						default: [],
						description:
							'Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
						hint: 'Applied in priority order, on top of your default dictionary, which always applies. Listing them needs a key with the dictionaries permission.',
					},
					{
						displayName: 'Pronunciations',
						name: 'pronunciations',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						default: {},
						placeholder: 'Add Pronunciation',
						description:
							'Entries for this request only, in the language above. They win over every dictionary.',
						options: [
							{
								displayName: 'Entry',
								name: 'entry',
								values: [
									{
										displayName: 'Term',
										name: 'term',
										type: 'string',
										default: '',
										placeholder: 'WhatsApp',
										description: 'The word or phrase to replace, as written in the text',
									},
									{
										displayName: 'Say As',
										name: 'sayAs',
										type: 'string',
										default: '',
										placeholder: 'Guatsáp',
										description:
											'How to say it, respelled in the spelling of the language being spoken',
									},
								],
							},
						],
					},
					{
						displayName: 'Temperature',
						name: 'temperature',
						type: 'number',
						typeOptions: { minValue: 0.1, maxValue: 1, numberPrecision: 2 },
						default: 0.3,
						description: 'How varied the delivery is. Higher sounds livelier and less predictable.',
					},
				],
			},

			// ---- Speech to Text ----
			{
				displayName: 'Input Binary Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				description:
					'Name of the binary field that holds the audio: FLAC, M4A, MP3, MP4, OGG, WAV or WebM, up to 25 MB and one hour. With Custom Vocabulary or Dictionaries: WAV only, up to 10 MB.',
				displayOptions: { show: { resource: ['speech'], operation: ['speechToText'] } },
			},
			{
				displayName: 'Options',
				name: 'sttOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['speech'], operation: ['speechToText'] } },
				options: [
					{
						displayName: 'Custom Vocabulary',
						name: 'keyterms',
						type: 'string',
						default: '',
						placeholder: 'Etxeberria, Invisalign, Clínica Sol',
						description:
							"Names, brands and terms to write your way when what is heard is close, comma-separated (up to 100, 40 characters each). Your default dictionary's words are added. Cannot be combined with word timestamps or speaker labels; the audio must be WAV.",
					},
					{
						displayName: 'Dictionary Names or IDs',
						name: 'dictionaryIds',
						type: 'multiOptions',
						typeOptions: { loadOptionsMethod: 'getDictionaries' },
						default: [],
						description:
							'Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
						hint: 'Their custom words apply to this transcription. Same limits as Custom Vocabulary.',
					},
					{
						displayName: 'Identify Speakers',
						name: 'diarize',
						type: 'boolean',
						default: false,
						description:
							'Whether to label who said each word. Runs on a CPU service, so it is not real time: a recording of an hour takes about ten minutes.',
					},
					{
						displayName: 'Include Word Timestamps',
						name: 'includeWords',
						type: 'boolean',
						default: false,
						description: 'Whether to return the list of words with start and end times',
					},
					{
						displayName: 'Language',
						name: 'languageCode',
						type: 'options',
						default: '',
						description: 'Language of the recording. Detected when left empty.',
						options: [
							{ name: 'Auto-Detect', value: '' },
							{ name: 'Basque', value: 'eu' },
							{ name: 'Catalan', value: 'ca' },
							{ name: 'English', value: 'en' },
							{ name: 'French', value: 'fr' },
							{ name: 'Galician', value: 'gl' },
							{ name: 'German', value: 'de' },
							{ name: 'Italian', value: 'it' },
							{ name: 'Portuguese', value: 'pt' },
							{ name: 'Spanish', value: 'es' },
						],
					},
					{
						displayName: 'Number of Speakers',
						name: 'numSpeakers',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 32 },
						default: 2,
						description: 'Number of speakers, if known. Improves the result.',
						displayOptions: { show: { diarize: [true] } },
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getDictionaries(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const response = parseJson(
					await this.helpers.httpRequestWithAuthentication.call(this, 'lokutorApi', {
						method: 'GET',
						url: `${BASE_URL}/pronunciation-dictionaries`,
						json: true,
					}),
				);
				const dictionaries = (response.dictionaries ?? []) as Array<{
					id: string;
					name: string;
					is_default?: boolean;
				}>;
				return dictionaries
					.map((d) => ({
						name: d.is_default ? `${d.name} (default, always applied)` : d.name,
						value: d.id,
					}))
					.sort((a, b) => a.name.localeCompare(b.name));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const operation = this.getNodeParameter('operation', 0) as string;

		for (let i = 0; i < items.length; i++) {
			try {
				if (operation === 'textToSpeech') {
					const text = this.getNodeParameter('text', i) as string;
					const opts = this.getNodeParameter('ttsOptions', i, {}) as IDataObject;
					const voice =
						((opts.cloneVoiceId as string) || '').trim() ||
						(this.getNodeParameter('voice', i) as string);
					const language = this.getNodeParameter('language', i) as string;
					const outField = this.getNodeParameter('binaryPropertyNameOut', i) as string;
					// Counted as the API counts: characters (code points), not UTF-16 units.
					const characters = [...text].length;
					if (!text.trim()) {
						throw new NodeOperationError(this.getNode(), 'Text is empty', { itemIndex: i });
					}
					if (characters > 5000) {
						throw new NodeOperationError(
							this.getNode(),
							`Text is ${characters} characters; the limit is 5,000. Split it into several items.`,
							{ itemIndex: i },
						);
					}

					const outputFormat = (opts.outputFormat as string) || 'wav';
					const format = OUTPUT_FORMATS[outputFormat] ?? OUTPUT_FORMATS.wav;
					const body: IDataObject = { text, voice, language };
					if (outputFormat !== 'wav') body.output_format = outputFormat;
					const dictionaryIds = toList(opts.dictionaryIds);
					if (dictionaryIds.length) body.dictionary_ids = dictionaryIds;
					const entries = ((opts.pronunciations as IDataObject)?.entry ?? []) as Array<{
						term?: string;
						sayAs?: string;
					}>;
					const pronunciations = entries
						.filter((e) => e.term?.trim() && e.sayAs?.trim())
						.map((e) => ({ term: e.term!.trim(), say_as: { [language]: e.sayAs!.trim() } }));
					if (pronunciations.length) body.pronunciations = pronunciations;
					if (opts.temperature !== undefined) body.temperature = opts.temperature;

					const response = (await this.helpers.httpRequestWithAuthentication.call(
						this,
						'lokutorApi',
						{
							method: 'POST',
							url: `${BASE_URL}/tts/synthesize`,
							body,
							json: true,
							encoding: 'arraybuffer',
							returnFullResponse: false,
						},
					)) as ArrayBuffer | Buffer;
					const audio = Buffer.from(response as ArrayBuffer);
					const binary = await this.helpers.prepareBinaryData(
						audio,
						(opts.fileName as string) || `speech.${format.extension}`,
						format.mimeType,
					);
					returnData.push({
						json: { voice, language, format: outputFormat, characters, bytes: audio.length },
						binary: { [outField]: binary },
						pairedItem: { item: i },
					});
				} else {
					const binaryName = this.getNodeParameter('binaryPropertyName', i) as string;
					const opts = this.getNodeParameter('sttOptions', i, {}) as IDataObject;
					const meta = this.helpers.assertBinaryData(i, binaryName);
					const data = await this.helpers.getBinaryDataBuffer(i, binaryName);
					const file = {
						filename: meta?.fileName || 'audio',
						contentType: meta?.mimeType || 'application/octet-stream',
						data,
					};
					const language = (opts.languageCode as string) || '';
					const keyterms = toList(opts.keyterms);
					const dictionaryIds = toList(opts.dictionaryIds);

					if (keyterms.length || dictionaryIds.length) {
						// Custom vocabulary is taken by /stt/transcribe, not by the ElevenLabs-compatible route below.
						if (opts.includeWords || opts.diarize) {
							throw new NodeOperationError(
								this.getNode(),
								'Custom Vocabulary and Dictionaries cannot be combined with Include Word Timestamps or Identify Speakers. Remove one of them.',
								{ itemIndex: i },
							);
						}
						const fields: Record<string, string> = {};
						if (language) fields.language = language;
						if (keyterms.length) fields.keyterms = keyterms.join(',');
						if (dictionaryIds.length) fields.dictionary_ids = dictionaryIds.join(',');
						const { body, contentType } = multipart(fields, { name: 'audio', ...file });
						const parsed = parseJson(
							await this.helpers.httpRequestWithAuthentication.call(this, 'lokutorApi', {
								method: 'POST',
								url: `${BASE_URL}/stt/transcribe`,
								headers: { 'Content-Type': contentType },
								body,
								json: false,
								timeout: 20 * 60 * 1000,
							}),
						);
						returnData.push({
							json: {
								text: (parsed.text as string) ?? '',
								language: (parsed.language as string) || undefined,
								durationSeconds: (parsed.duration_seconds as number) ?? 0,
							},
							pairedItem: { item: i },
						});
						continue;
					}

					const fields: Record<string, string> = { timestamps_granularity: 'word' };
					if (language) fields.language_code = language;
					if (opts.diarize) {
						fields.diarize = 'true';
						if (opts.numSpeakers) fields.num_speakers = String(opts.numSpeakers);
					}
					const { body, contentType } = multipart(fields, { name: 'file', ...file });

					const response = (await this.helpers.httpRequestWithAuthentication.call(
						this,
						'lokutorApi',
						{
							method: 'POST',
							url: `${BASE_URL}/v1/speech-to-text`,
							headers: { 'Content-Type': contentType },
							body,
							json: false,
							timeout: 45 * 60 * 1000,
						},
					)) as string | IDataObject;
					const parsed = parseJson(response) as {
						text?: string;
						language_code?: string;
						words?: SttWord[];
					};
					const words = (parsed.words ?? []).filter((w) => w.type !== 'spacing');
					const out: IDataObject = {
						text: parsed.text ?? '',
						language: parsed.language_code
							? (LANGUAGE_3_TO_1[parsed.language_code] ?? parsed.language_code)
							: undefined,
						durationSeconds: words.length ? Math.max(...words.map((w) => w.end)) : 0,
					};
					if (opts.diarize) {
						out.speakers = [...new Set(words.map((w) => w.speaker_id ?? 'speaker_0'))];
					}
					if (opts.includeWords || opts.diarize) {
						out.words = words.map((w) => ({
							text: w.text,
							start: w.start,
							end: w.end,
							...(opts.diarize ? { speaker: w.speaker_id } : {}),
						}));
					}
					returnData.push({ json: out, pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), error.message, { itemIndex: i });
				}
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}
		return [returnData];
	}
}
