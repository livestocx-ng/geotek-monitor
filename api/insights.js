import { handleApi } from '../server/api.mjs';

export default function handler(req, res) {
	return handleApi('insights', req, res, process.env);
}
