const express = require('express');
const router = express.Router();
const appLinks = require('../config/appLinks');

// iOS Universal Links verification file. Must be served with no redirects,
// as application/json, without the .json extension (Apple spec).
router.get('/apple-app-site-association', (req, res) => {
    res.type('application/json').json({
        applinks: {
            details: [
                {
                    appID: `${appLinks.iosTeamId}.${appLinks.appId}`,
                    paths: ['/mobile/location*'],
                },
            ],
        },
    });
});

// Android App Links verification file — proves domain and app are owned by
// the same party. Must be served as application/json, no redirects, no auth.
router.get('/assetlinks.json', (req, res) => {
    res.type('application/json').json([
        {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
                namespace: 'android_app',
                package_name: appLinks.appId,
                sha256_cert_fingerprints: appLinks.androidSha256Fingerprints,
            },
        },
    ]);
});

module.exports = router;
