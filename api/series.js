import { handleApi } from '../server/api.mjs';

export default function handler(req, res) {
	return handleApi('series', req, res, process.env);
}
