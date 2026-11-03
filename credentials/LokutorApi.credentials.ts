import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class LokutorApi implements ICredentialType {
	name = 'lokutorApi';

	displayName = 'Lokutor API';

	icon: Icon = { light: 'file:../nodes/Lokutor/lokutor.svg', dark: 'file:../nodes/Lokutor/lokutor.dark.svg' };

	documentationUrl = 'https://docs.lokutor.com/authentication';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Create a key in the Lokutor dashboard at app.lokutor.com',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// Free, authenticated and read-only: answers 401 for a wrong key.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.lokutor.com',
			url: '/pronunciation-dictionaries',
			method: 'GET',
		},
	};
}
