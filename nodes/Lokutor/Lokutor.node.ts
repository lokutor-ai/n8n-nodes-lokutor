import type {
	IDataObject,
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
	parts.push(
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
		),
		file.data,
		Buffer.from(`\r\n--${boundary}--\r\n`),
	);
	return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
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
						description: 'Turn text into a WAV audio file',
					},
					{
						name: 'Speech to Text',
						value: 'speechToText',
						action: 'Transcribe speech to text',
						description: 'Transcribe a WAV audio file',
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
							'A cloned voice from your account. When set, it replaces the Voice above.',
					},
					{
						displayName: 'File Name',
						name: 'fileName',
						type: 'string',
						default: 'speech.wav',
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
					'Name of the binary field that holds the audio. It must be a WAV file (PCM, 8 or 16 bit, 8-48 kHz, up to 10 MB without speaker labels).',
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
						displayName: 'Identify Speakers',
						name: 'diarize',
						type: 'boolean',
						default: false,
						description:
							'Whether to label who said each word. Runs on a CPU service, so it is not real time: a recording of an hour takes about eleven minutes.',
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

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const operation = this.getNodeParameter('operation', 0) as string;

		for (let i = 0; i < items.length; i++) {
			try {
				if (operation === 'textToSpeech') {
					const text = this.getNodeParameter('text', i) as string;
					const opts = this.getNodeParameter('ttsOptions', i, {}) as IDataObject;
					const voice = (opts.cloneVoiceId as string) || (this.getNodeParameter('voice', i) as string);
					const language = this.getNodeParameter('language', i) as string;
					const outField = this.getNodeParameter('binaryPropertyNameOut', i) as string;
					if (!text.trim()) {
						throw new NodeOperationError(this.getNode(), 'Text is empty', { itemIndex: i });
					}
					if (text.length > 5000) {
						throw new NodeOperationError(
							this.getNode(),
							`Text is ${text.length} characters; the limit is 5,000. Split it into several items.`,
							{ itemIndex: i },
						);
					}

					const response = (await this.helpers.httpRequestWithAuthentication.call(
						this,
						'lokutorApi',
						{
							method: 'POST',
							url: `${BASE_URL}/tts/synthesize`,
							body: { text, voice, language },
							json: true,
							encoding: 'arraybuffer',
							returnFullResponse: false,
						},
					)) as ArrayBuffer | Buffer;
					const audio = Buffer.from(response as ArrayBuffer);
					const binary = await this.helpers.prepareBinaryData(
						audio,
						(opts.fileName as string) || 'speech.wav',
						'audio/wav',
					);
					returnData.push({
						json: { voice, language, characters: text.length, bytes: audio.length },
						binary: { [outField]: binary },
						pairedItem: { item: i },
					});
				} else {
					const binaryName = this.getNodeParameter('binaryPropertyName', i) as string;
					const opts = this.getNodeParameter('sttOptions', i, {}) as IDataObject;
					this.helpers.assertBinaryData(i, binaryName);
					const data = await this.helpers.getBinaryDataBuffer(i, binaryName);

					const fields: Record<string, string> = { timestamps_granularity: 'word' };
					if (opts.languageCode) fields.language_code = opts.languageCode as string;
					if (opts.diarize) {
						fields.diarize = 'true';
						if (opts.numSpeakers) fields.num_speakers = String(opts.numSpeakers);
					}
					const { body, contentType } = multipart(fields, {
						name: 'file',
						filename: 'audio.wav',
						contentType: 'audio/wav',
						data,
					});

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
					const parsed = (typeof response === 'string' ? JSON.parse(response) : response) as {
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
