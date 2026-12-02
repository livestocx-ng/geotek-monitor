import { handleApi } from '../server/api.mjs';

export default function handler(req, res) {
	return handleApi('states', req, res, process.env);
}
