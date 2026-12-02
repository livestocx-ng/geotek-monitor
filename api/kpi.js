import { handleApi } from '../server/api.mjs';

export default function handler(req, res) {
	return handleApi('kpi', req, res, process.env);
}
