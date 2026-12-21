export default {

    async fetch(request, env) {

        const url = new URL(request.url);

        // =========================================
        // SNOW APPLICATION API
        // =========================================

        if (url.pathname === "/api/snow-application") {

            if (request.method !== "POST") {

                return Response.json(
                    {
                        error: "Method not allowed"
                    },
                    {
                        status: 405
                    }
                );

            }

            // Firebase connection will go here.
            return Response.json(
                {
                    success: false,
                    message: "Snow application backend not configured yet."
                },
                {
                    status: 503
                }
            );

        }

        // =========================================
        // PUBLIC WEBSITE + CRM
        // =========================================

        return env.ASSETS.fetch(request);

    }

};